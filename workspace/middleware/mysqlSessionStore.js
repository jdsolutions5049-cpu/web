const session = require('express-session');
const crypto = require('crypto');

class MySQLSessionStore extends session.Store {
  constructor(sequelize, { ttlSeconds = 60 * 60 * 2 } = {}) {
    super();
    this.sequelize = sequelize;
    this.ttlSeconds = ttlSeconds;
  }

  storageKey(sid) {
    return crypto.createHmac('sha256', process.env.SESSION_SECRET).update(sid).digest('hex');
  }

  getExpiresAt(sessionData) {
    return sessionData?.cookie?.expires
      ? new Date(sessionData.cookie.expires)
      : new Date(Date.now() + this.ttlSeconds * 1000);
  }

  get(sid, callback) {
    this.sequelize.query(
      'SELECT data FROM workspace_sessions WHERE sid_hash = :sidHash AND expires_at > :now LIMIT 1',
      {
        replacements: { sidHash: this.storageKey(sid), now: new Date() },
        type: this.sequelize.QueryTypes.SELECT,
      }
    )
      .then((rows) => {
        if (!rows || rows.length === 0) return callback(null, null);
        return callback(null, JSON.parse(rows[0].data));
      })
      .catch((err) => callback(err));
  }

  set(sid, sessionData, callback = () => {}) {
    const now = new Date();
    const expiresAt = this.getExpiresAt(sessionData);
    const userId = sessionData?.wsUser?.id || null;
    const payload = JSON.stringify(sessionData);

    this.sequelize.query(
      `INSERT INTO workspace_sessions (sid_hash, user_id, data, expires_at, created_at, updated_at)
       VALUES (:sidHash, :userId, :data, :expiresAt, :now, :now)
       ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), data = VALUES(data), expires_at = VALUES(expires_at), updated_at = VALUES(updated_at)`,
      {
        replacements: {
          sidHash: this.storageKey(sid),
          userId,
          data: payload,
          expiresAt,
          now,
        },
      }
    )
      .then(() => callback())
      .catch((err) => callback(err));
  }

  touch(sid, sessionData, callback = () => {}) {
    const expiresAt = this.getExpiresAt(sessionData);
    this.sequelize.query(
      'UPDATE workspace_sessions SET expires_at = :expiresAt, updated_at = :now WHERE sid_hash = :sidHash',
      {
        replacements: {
          sidHash: this.storageKey(sid),
          expiresAt,
          now: new Date(),
        },
      }
    )
      .then(() => callback())
      .catch((err) => callback(err));
  }

  destroy(sid, callback = () => {}) {
    this.sequelize.query(
      'DELETE FROM workspace_sessions WHERE sid_hash = :sidHash',
      { replacements: { sidHash: this.storageKey(sid) } }
    )
      .then(() => callback())
      .catch((err) => callback(err));
  }
}

module.exports = MySQLSessionStore;
