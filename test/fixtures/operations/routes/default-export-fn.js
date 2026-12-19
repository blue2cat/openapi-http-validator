/** @type {import('express').RequestHandler} */
const get = (_req, res) => {
  res.json({ message: 'It Works!' });
};
exports.default = { 'test#get': get };
