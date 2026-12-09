// Matcher evaluation for the FindIt.ai Matchmaking Agent.
// Measures top-1 accuracy, Recall@5, false-match rate at the app's
// notification threshold, and median runtime, then compares the
// multi-signal matcher with a keyword-only baseline.
//
// Run with: npm run eval:matcher
// Regression gate: npm run eval:matcher:check (exits non-zero below eval/thresholds.json)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findMatches } from '../server/agents.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataset = JSON.parse(fs.readFileSync(path.join(__dirname, 'dataset.json'), 'utf8'));
const thresholds = JSON.parse(fs.readFileSync(path.join(__dirname, 'thresholds.json'), 'utf8'));
const CHECK_MODE = process.argv.includes('--check');
const items = dataset.items.map((item) => ({ ...item, status: 'open' }));
const THRESHOLD = dataset.threshold ?? 45;

const partnerOf = new Map();
for (const { lostId, foundId } of dataset.pairs) {
  partnerOf.set(lostId, foundId);
  partnerOf.set(foundId, lostId);
}

const lostItems = items.filter((item) => item.type === 'lost');
const foundItems = items.filter((item) => item.type === 'found');
const labelledLost = lostItems.filter((item) => partnerOf.has(item.id));

// Keyword-only baseline: Jaccard similarity over title + description tokens.
const STOP_WORDS = new Set(['the', 'and', 'with', 'near', 'found', 'lost', 'item', 'this', 'that', 'from',
  'have', 'has', 'was', 'for', 'inside', 'into', 'left', 'about', 'after', 'while', 'there', 'their']);
function tokens(text) {
  return new Set(String(text || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/).filter((word) => word.length > 2 && !STOP_WORDS.has(word)));
}
function keywordScore(a, b) {
  const left = tokens(`${a.title} ${a.description}`);
  const right = tokens(`${b.title} ${b.description}`);
  if (!left.size || !right.size) return 0;
  let common = 0;
  for (const term of left) if (right.has(term)) common++;
  return Math.round((common / (left.size + right.size - common)) * 100);
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function scoreRanker(scoreFor) {
  return lostItems.map((lost) => ({
    lost,
    ranked: foundItems
      .map((found) => ({ found, score: scoreFor(lost, found) }))
      .sort((a, b) => b.score - a.score || a.found.id.localeCompare(b.found.id))
  }));
}

function summarize(predictions) {
  const top1Hits = [];
  const recallHits = [];
  for (const { lost, ranked } of predictions) {
    if (!partnerOf.has(lost.id)) continue;
    const partner = partnerOf.get(lost.id);
    top1Hits.push(ranked[0]?.found.id === partner);
    recallHits.push(ranked.slice(0, 5).some((candidate) => candidate.found.id === partner));
  }
  const surfaced = [];
  for (const { lost, ranked } of predictions) {
    for (const candidate of ranked) {
      if (candidate.score < THRESHOLD) continue;
      surfaced.push({
        lostId: lost.id,
        foundId: candidate.found.id,
        score: candidate.score,
        correct: partnerOf.get(lost.id) === candidate.found.id
      });
    }
  }
  const correctSurfaced = surfaced.filter((pair) => pair.correct).length;
  return {
    top1Accuracy: top1Hits.filter(Boolean).length / top1Hits.length,
    recallAt5: recallHits.filter(Boolean).length / recallHits.length,
    labelledPairs: top1Hits.length,
    surfacedPairs: surfaced.length,
    correctSurfacedPairs: correctSurfaced,
    surfacedRecall: correctSurfaced / top1Hits.length,
    surfacedPrecision: surfaced.length ? correctSurfaced / surfaced.length : 0,
    falseMatchRate: surfaced.length ? 1 - correctSurfaced / surfaced.length : 0,
    falsePositives: surfaced.filter((pair) => !pair.correct).map((pair) => ({
      lost: items.find((item) => item.id === pair.lostId)?.title,
      found: items.find((item) => item.id === pair.foundId)?.title,
      score: pair.score
    })),
    misses: predictions
      .filter(({ lost, ranked }) => partnerOf.has(lost.id) && ranked[0]?.found.id !== partnerOf.get(lost.id))
      .map(({ lost, ranked }) => ({
        lost: lost.title,
        expected: items.find((item) => item.id === partnerOf.get(lost.id))?.title,
        predicted: ranked[0]?.found.title,
        score: ranked[0]?.score
      }))
  };
}

// Build the matcher's score table once from the real implementation.
const computed = findMatches(items, 0);
const matcherScores = new Map(computed.map((match) => [`${match.lostItemId}::${match.foundItemId}`, match.score]));
const matcherResults = summarize(scoreRanker((lost, found) => matcherScores.get(`${lost.id}::${found.id}`) ?? 0));

const baselineResults = summarize(scoreRanker(keywordScore));

// Median runtime of the matcher over the full candidate set (7 runs).
const runtimes = [];
for (let run = 0; run < 7; run++) {
  const start = performance.now();
  findMatches(items, 0);
  runtimes.push(performance.now() - start);
}
const medianRuntimeMs = median(runtimes);

const percent = (value) => `${(value * 100).toFixed(1)}%`;
const results = {
  generatedAt: new Date().toISOString(),
  dataset: {
    reports: items.length,
    lost: lostItems.length,
    found: foundItems.length,
    labelledPairs: dataset.pairs.length,
    candidatesPerLostItem: foundItems.length
  },
  threshold: THRESHOLD,
  matcher: { ...matcherResults, medianRuntimeMs: Number(medianRuntimeMs.toFixed(3)) },
  baseline: baselineResults,
  humanConfirmedRecoveryRate: null,
  notes: [
    'Scores are candidate-ranking scores, not calibrated probabilities of ownership.',
    'False-match rate is the share of surfaced pairs (score >= threshold) whose lost/found items are not a labelled pair.',
    'The keyword-only baseline ranks by Jaccard similarity of title + description tokens and uses the same numeric threshold.',
    'Human-confirmed recovery rate cannot be measured offline: it requires reviewer decisions in the running app. The labelled pairs here act as ground truth for matching only.',
    'Dataset is synthetic and small; treat results as an initial regression baseline, not a benchmark.'
  ]
};

const percentageMetrics = new Set(['top1Accuracy', 'recallAt5', 'surfacedRecall', 'surfacedPrecision', 'falseMatchRate']);
const actualMetrics = {
  top1Accuracy: matcherResults.top1Accuracy,
  recallAt5: matcherResults.recallAt5,
  surfacedRecall: matcherResults.surfacedRecall,
  surfacedPrecision: matcherResults.surfacedPrecision,
  falseMatchRate: matcherResults.falseMatchRate,
  medianRuntimeMs
};
const checkResults = Object.entries(thresholds).map(([metric, rule]) => {
  const actual = actualMetrics[metric];
  const limit = rule.min ?? rule.max;
  const passed = rule.min != null ? actual >= limit : actual <= limit;
  return { metric, actual, rule, passed };
});
if (CHECK_MODE) results.regression = { passed: checkResults.every((check) => check.passed), checks: checkResults };

fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify(results, null, 2) + '\n');

const rows = [
  ['Metric', 'Multi-signal matcher', 'Keyword-only baseline'],
  ['Top-1 accuracy', percent(matcherResults.top1Accuracy), percent(baselineResults.top1Accuracy)],
  ['Recall@5', percent(matcherResults.recallAt5), percent(baselineResults.recallAt5)],
  ['Surfaced pairs (score >= ' + THRESHOLD + ')', String(matcherResults.surfacedPairs), String(baselineResults.surfacedPairs)],
  ['Surfaced-pair recall', percent(matcherResults.surfacedRecall), percent(baselineResults.surfacedRecall)],
  ['Surfaced-pair precision', percent(matcherResults.surfacedPrecision), percent(baselineResults.surfacedPrecision)],
  ['False-match rate', percent(matcherResults.falseMatchRate), percent(baselineResults.falseMatchRate)],
  ['Median runtime', `${medianRuntimeMs.toFixed(2)} ms`, 'not measured']
];
const widths = rows[0].map((_, column) => Math.max(...rows.map((row) => row[column].length)));
console.log(`\nMatcher evaluation — ${items.length} reports, ${dataset.pairs.length} labelled pairs, ${foundItems.length} candidates per lost item\n`);
for (const row of rows) console.log(row.map((cell, column) => cell.padEnd(widths[column])).join('  '));
if (matcherResults.misses.length) {
  console.log('\nMatcher top-1 misses:');
  for (const miss of matcherResults.misses) {
    console.log(`  - ${miss.lost} -> predicted "${miss.predicted}" (${miss.score}%) instead of "${miss.expected}"`);
  }
}
if (CHECK_MODE) {
  const format = (metric, value) => percentageMetrics.has(metric) ? `${(value * 100).toFixed(1)}%` : `${value.toFixed(2)} ms`;
  console.log('\nRegression gate (eval/thresholds.json):');
  for (const check of checkResults) {
    const limit = check.rule.min != null ? `min ${check.rule.min}` : `max ${check.rule.max}`;
    console.log(`  ${check.passed ? 'PASS' : 'FAIL'}  ${check.metric}: ${format(check.metric, check.actual)} (${limit})`);
  }
  if (!checkResults.every((check) => check.passed)) {
    console.error('\nMatcher regression gate failed.\n');
    process.exitCode = 1;
  } else {
    console.log('\nMatcher regression gate passed.\n');
  }
}

if (matcherResults.falsePositives.length) {
  console.log('\nMatcher false positives at the threshold:');
  for (const pair of matcherResults.falsePositives) {
    console.log(`  - "${pair.lost}" <-> "${pair.found}" (${pair.score}%)`);
  }
}
console.log('\nWrote eval/results.json. Human-confirmed recovery rate: not measurable offline.\n');
