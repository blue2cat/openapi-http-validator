/** @type {import('express').RequestHandler} */
exports.ping = (_req, res) => {
  res.send('pong');
};
