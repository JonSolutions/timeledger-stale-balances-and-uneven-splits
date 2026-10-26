import React, { useCallback, useEffect, useState } from 'react';
import * as api from './api';
import './App.css';

function formatMinutes(m) {
  const h = Math.floor(Math.abs(m) / 60);
  const mm = Math.abs(m) % 60;
  const sign = m < 0 ? '-' : '';
  return `${sign}${h}h ${mm}m`;
}

function BalanceLine({ balance }) {
  return (
    <li className="balance-line" data-testid={`balance-${balance.person_id}`}>
      <span className="balance-line__name">{balance.name}</span>
      <span className="balance-line__amount">{formatMinutes(balance.balance_minutes)}</span>
    </li>
  );
}

export default function App() {
  const [people, setPeople] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [balances, setBalances] = useState([]);
  const [error, setError] = useState('');

  const [personName, setPersonName] = useState('');

  const [description, setDescription] = useState('');
  const [minutes, setMinutes] = useState('');
  const [loggedBy, setLoggedBy] = useState('');
  const [credited, setCredited] = useState([]);
  const [creditedWeights, setCreditedWeights] = useState({});

  const [adjustPerson, setAdjustPerson] = useState('');
  const [adjustMinutes, setAdjustMinutes] = useState('');

  const fetchPeople = useCallback(async () => {
    setPeople(await api.getPeople());
  }, []);
  const fetchSessions = useCallback(async () => {
    setSessions(await api.getSessions());
  }, []);
  const fetchBalances = useCallback(async () => {
    setBalances(await api.getBalances());
  }, []);

  useEffect(() => {
    Promise.all([fetchPeople(), fetchSessions(), fetchBalances()]).catch((e) => setError(e.message));
  }, [fetchPeople, fetchSessions, fetchBalances]);

  async function handleAddPerson(e) {
    e.preventDefault();
    setError('');
    const name = personName.trim();
    if (!name) return;
    try {
      await api.createPerson(name);
      setPersonName('');
      await fetchPeople();
    } catch (err) {
      setError(err.message);
    }
  }

  function toggleCredited(id) {
    setCredited((prev) => (prev.includes(id) ? prev.filter((p) => p !== id) : [...prev, id]));
  }

  function setCreditedWeight(id, value) {
    setCreditedWeights((prev) => ({ ...prev, [id]: value }));
  }

  async function handleAddSession(e) {
    e.preventDefault();
    setError('');
    const minutesValue = Math.round(parseFloat(minutes));
    if (!description.trim() || !loggedBy || !Number.isFinite(minutesValue) || minutesValue <= 0 || credited.length === 0) {
      setError('Fill in a description, a positive number of minutes, who logged it, and who gets credit.');
      return;
    }
    try {
      const weights = {};
      credited.forEach((id) => {
        const raw = creditedWeights[id];
        const parsed = Number(raw);
        weights[id] = Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
      });
      await api.createSession({
        description: description.trim(),
        minutes: minutesValue,
        logged_by: Number(loggedBy),
        credited_ids: credited.map(Number),
        weights
      });
      setDescription('');
      setMinutes('');
      setCredited([]);
      setCreditedWeights({});
      await fetchSessions();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDeleteSession(id) {
    setError('');
    try {
      await api.deleteSession(id);
      await Promise.all([fetchSessions(), fetchBalances()]);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleAdjust(e) {
    e.preventDefault();
    setError('');
    const minutesValue = Math.round(parseFloat(adjustMinutes));
    if (!adjustPerson || !Number.isFinite(minutesValue) || minutesValue <= 0) {
      setError('Choose who the write-off is for and a positive number of minutes.');
      return;
    }
    try {
      await api.createAdjustment({
        person_id: Number(adjustPerson),
        minutes: minutesValue
      });
      setAdjustMinutes('');
      await fetchBalances();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="app">
      <header className="app__header">
        <h1>TimeLedger</h1>
        <p className="app__tagline">Log billable time and keep everyone's credited hours straight.</p>
      </header>

      {error && (
        <div className="banner banner--error" data-testid="error-banner">
          {error}
        </div>
      )}

      <div className="layout">
        <section className="panel">
          <h2>Team</h2>
          <ul className="people-list" data-testid="people-list">
            {people.map((p) => (
              <li key={p.id} data-testid={`person-${p.id}`}>
                {p.name}
              </li>
            ))}
          </ul>
          <form className="inline-form" data-testid="add-person-form" onSubmit={handleAddPerson}>
            <input
              type="text"
              placeholder="Add a team member"
              value={personName}
              onChange={(e) => setPersonName(e.target.value)}
              data-testid="person-name-input"
            />
            <button type="submit">Add</button>
          </form>

          <h2>Log time</h2>
          <form className="stacked-form" data-testid="add-session-form" onSubmit={handleAddSession}>
            <label>
              What was worked on
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                data-testid="session-description-input"
              />
            </label>
            <label>
              Minutes
              <input
                type="number"
                step="1"
                min="0"
                value={minutes}
                onChange={(e) => setMinutes(e.target.value)}
                data-testid="session-minutes-input"
              />
            </label>
            <label>
              Logged by
              <select value={loggedBy} onChange={(e) => setLoggedBy(e.target.value)} data-testid="session-logged-by-select">
                <option value="">Choose a person</option>
                {people.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="participants">
              <legend>Credit to</legend>
              {people.map((p) => (
                <label key={p.id} className="checkbox-label">
                  <input
                    type="checkbox"
                    checked={credited.includes(p.id)}
                    onChange={() => toggleCredited(p.id)}
                    data-testid={`credited-${p.id}`}
                  />
                  {p.name}
                  {credited.includes(p.id) && (
                    <input
                      type="number"
                      className="participant-shares"
                      min="1"
                      step="1"
                      placeholder="shares"
                      title={`${p.name}'s shares of this time (default 1, everyone equal)`}
                      value={creditedWeights[p.id] || ''}
                      onChange={(e) => setCreditedWeight(p.id, e.target.value)}
                      data-testid={`shares-${p.id}`}
                    />
                  )}
                </label>
              ))}
            </fieldset>
            <button type="submit">Log time</button>
          </form>

          <h2>Write off time</h2>
          <form className="inline-form" data-testid="adjust-form" onSubmit={handleAdjust}>
            <select value={adjustPerson} onChange={(e) => setAdjustPerson(e.target.value)} data-testid="adjust-person-select">
              <option value="">Who</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <input
              type="number"
              step="1"
              min="0"
              placeholder="Minutes"
              value={adjustMinutes}
              onChange={(e) => setAdjustMinutes(e.target.value)}
              data-testid="adjust-minutes-input"
            />
            <button type="submit">Write off</button>
          </form>
        </section>

        <section className="panel">
          <h2>Balances</h2>
          <ul className="balances-list" data-testid="balances-panel">
            {balances.map((b) => (
              <BalanceLine key={b.person_id} balance={b} />
            ))}
          </ul>

          <h2>Session history</h2>
          <ul className="session-list" data-testid="session-list">
            {sessions
              .slice()
              .reverse()
              .map((session) => {
                const logger = people.find((p) => p.id === session.logged_by);
                return (
                  <li key={session.id} className="session-item" data-testid={`session-item-${session.id}`}>
                    <div className="session-item__row">
                      <span className="session-item__description">{session.description}</span>
                      <span className="session-item__amount">{formatMinutes(session.minutes)}</span>
                    </div>
                    <div className="session-item__meta">
                      logged by {logger ? logger.name : 'someone removed'}
                      <button
                        type="button"
                        className="session-item__delete"
                        onClick={() => handleDeleteSession(session.id)}
                        data-testid={`delete-session-${session.id}`}
                      >
                        Delete
                      </button>
                    </div>
                  </li>
                );
              })}
          </ul>
        </section>
      </div>
    </div>
  );
}
