import { app } from '../server/app.js';

export default function handler(req, res) {
  const parsed = new URL(req.url || '/', 'http://localhost');
  const route = parsed.searchParams.get('__route');
  if (route) {
    parsed.searchParams.delete('__route');
    const query = parsed.searchParams.toString();
    req.url = route + (query ? `?${query}` : '');
    req.originalUrl = req.url;
  }
  return app(req, res);
}
