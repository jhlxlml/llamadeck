const { parentPort, workerData } = require('worker_threads');
const { inspectEngine } = require('./services/engine-resolver.cjs');
parentPort.postMessage(inspectEngine(workerData.directory));
