const { app } = require('electron');
const path = require('node:path');
if (!process.env.DUNE_TEST_PROFILE || process.env.CONTENT_EXTRACTOR_ENDPOINT !== 'https://capture.example.org/extract') throw new Error('Isolated web test required');
app.setPath('userData', process.env.DUNE_TEST_PROFILE);
const article = JSON.parse(process.env.CONTENT_TEST_ARTICLE);
globalThis.articleCalls = 0;
globalThis.fetch = async (url, options) => {
  globalThis.articleCalls++;
  const partial = options.body === JSON.stringify({ url: 'https://example.org/Partial' });
  if (url !== process.env.CONTENT_EXTRACTOR_ENDPOINT || options.redirect !== 'error' ||
      (!partial && options.body !== JSON.stringify({url:'https://example.org/Study?b=2&a=1'})) ||
      Object.keys(options.headers).length !== 1) throw new Error('Unexpected extractor request');
  if (partial) return Response.json({ ...article, title: 'Selected quote', finalUrl: 'https://example.org/Partial',
    coverage: 'partial', limitations: 'A table was omitted.', blocks: ['Private parent', 'Repeat 🙂', 'Repeat 🙂'] });
  if (globalThis.articleCalls > 1) article.blocks[1] = '39 of 80 returned.';
  return Response.json(article);
};
require(path.resolve(process.cwd(), '.vite/build/bootstrap.cjs'));
