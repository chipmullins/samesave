// Runs in a separate thread: turns the big YAML file into the compact index.
const { parentPort, workerData } = require('worker_threads');
const { buildIndex } = require('./manifestIndex');

parentPort.postMessage(buildIndex(workerData));
