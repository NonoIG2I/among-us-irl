const session = require('express-session');

const sessionMiddleware = session({
  secret: process.env.SESSION_SECRET || 'amongus_irl_session_secret',
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    maxAge: 1000 * 60 * 60 * 8, // 8 heures
  },
});

module.exports = sessionMiddleware;
