const express = require('express');
const { serve } = require('inngest/express');
const { inngest } = require('./src/inngest');
const { functions } = require('./src/functions');

const app = express();
app.use(express.json());

app.use('/api/inngest', serve({ client: inngest, functions }));

app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.listen(3000, () => console.log('Server listening on http://localhost:3000'));
