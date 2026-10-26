const express = require('express');
const cors = require('cors');
const store = require('./store');

const app = express();
app.use(cors());
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.get('/api/people', (req, res) => {
  res.json(store.listPeople());
});

app.post('/api/people', (req, res) => {
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  if (!name) {
    return res.status(400).json({ error: 'name is required' });
  }
  const person = store.createPerson(name);
  res.status(201).json(person);
});

app.get('/api/sessions', (req, res) => {
  res.json(store.listSessions());
});

app.post('/api/sessions', (req, res) => {
  const {
    description,
    minutes,
    logged_by: loggedBy,
    credited_ids: creditedIds,
    weights
  } = req.body;

  const cleanDescription = typeof description === 'string' ? description.trim() : '';
  if (!cleanDescription) {
    return res.status(400).json({ error: 'description is required' });
  }
  if (!Number.isInteger(minutes) || minutes <= 0) {
    return res.status(400).json({ error: 'minutes must be a positive integer' });
  }
  if (!store.findPerson(loggedBy)) {
    return res.status(400).json({ error: 'logged_by must reference an existing person' });
  }
  if (!Array.isArray(creditedIds) || creditedIds.length === 0) {
    return res.status(400).json({ error: 'credited_ids must be a non-empty array' });
  }
  for (const id of creditedIds) {
    if (!store.findPerson(id)) {
      return res.status(400).json({ error: `credited_ids contains unknown person ${id}` });
    }
  }
  if (weights !== undefined && (typeof weights !== 'object' || weights === null || Array.isArray(weights))) {
    return res.status(400).json({ error: 'weights must be an object mapping person id to a positive weight' });
  }

  const session = store.createSession({
    description: cleanDescription,
    minutes,
    loggedBy,
    creditedIds,
    weights
  });
  res.status(201).json(session);
});

app.delete('/api/sessions/:id', (req, res) => {
  const id = req.params.id;
  const removed = store.deleteSession(id);
  if (!removed) {
    return res.status(404).json({ error: `no session with id ${id}` });
  }
  res.status(200).json({ deleted: true, id });
});

app.get('/api/balances', (req, res) => {
  res.json(store.computeBalances());
});

app.get('/api/adjustments', (req, res) => {
  res.json(store.listAdjustments());
});

app.post('/api/adjustments', (req, res) => {
  const { person_id: personId, minutes } = req.body;

  if (!store.findPerson(personId)) {
    return res.status(400).json({ error: 'person_id must reference an existing person' });
  }
  if (!Number.isInteger(minutes) || minutes <= 0) {
    return res.status(400).json({ error: 'minutes must be a positive integer' });
  }

  const adjustment = store.createAdjustment({ personId, minutes });
  res.status(201).json(adjustment);
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`TimeLedger backend listening on port ${PORT}`);
});

module.exports = app;
