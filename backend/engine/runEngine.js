'use strict';

/**
 * Standalone engine runner. Use this if you want to run the
 * scanner as a separate process (e.g. via cron or a worker).
 *
 * Usage:
 *   node backend/engine/runEngine.js [--once]
 */

const engineRunner = require('./engineRunner');
const logger = require('../utils/logger');

const once = process.argv.includes('--once');

if (once) {
  engineRunner
    .runOnce()
    .then(() => {
      logger.info('One-shot engine run complete.');
      process.exit(0);
    })
    .catch((e) => {
      logger.error('Engine run failed:', e.message);
      process.exit(1);
    });
} else {
  engineRunner.start();
  process.on('SIGINT', () => {
    engineRunner.stop();
    process.exit(0);
  });
}
