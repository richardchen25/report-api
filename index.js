const express = require('express');
const crypto = require('crypto');
const { serve } = require('inngest/express');
const { inngest } = require('./src/inngest');
const { functions } = require('./src/functions');
const { reports } = require('./src/store');

const app = express();
app.use(express.json());

app.use('/api/inngest', serve({ client: inngest, functions }));

app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.post('/reports', async (req, res) => {
  const { topic } = req.body;

  if (!topic) {
    return res.status(400).json({ error: 'topic is required' });
  }

  const id = crypto.randomUUID();
  reports.set(id, { id, topic, status: 'pending' });

  await inngest.send({
    name: 'report/requested',
    data: { id, topic }
  });

  res.status(202).json({ id, status: 'pending' });
});

app.get('/reports/:id', (req, res) => {
  const report = reports.get(req.params.id);
  if (!report) {
    return res.status(404).json({ error: 'Report not found' });
  }
  res.json(report);
});

app.listen(3000, () => console.log('Server listening on http://localhost:3000'));
