import { startServer } from './app.js';

startServer().catch((error) => {
  console.error('FindIt.ai could not start:', error.message);
  process.exitCode = 1;
});
