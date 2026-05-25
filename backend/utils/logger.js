'use strict';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const currentLevel = LEVELS[process.env.LOG_LEVEL || 'info'] || LEVELS.info;

function fmt(level, args) {
  const ts = new Date().toISOString();
  const tag = `[${ts}] [${level.toUpperCase()}]`;
  return [tag, ...args];
}

const logger = {
  debug: (...a) => LEVELS.debug >= currentLevel && console.log(...fmt('debug', a)),
  info: (...a) => LEVELS.info >= currentLevel && console.log(...fmt('info', a)),
  warn: (...a) => LEVELS.warn >= currentLevel && console.warn(...fmt('warn', a)),
  error: (...a) => LEVELS.error >= currentLevel && console.error(...fmt('error', a)),
};

module.exports = logger;
