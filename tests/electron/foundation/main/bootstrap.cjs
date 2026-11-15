// Excluded test entry: profile is set before the unchanged production artifact executes.
const { app } = require('electron');
const path = require('node:path');
if (!process.env.DUNE_TEST_PROFILE) throw new Error('Isolated test profile required');
app.setPath('userData', process.env.DUNE_TEST_PROFILE);
require(path.resolve(process.cwd(), '.vite/build/bootstrap.cjs'));
