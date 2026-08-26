const express = require('express');
const app = express();

app.get('/health', (req, res) => res.json({ status: 'ok' }));

app.listen(3000, () => console.log('Server listening on http://localhost:3000'));
