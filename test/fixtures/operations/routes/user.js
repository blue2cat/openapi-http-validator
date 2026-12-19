/** @type {import('express').RequestHandler} */
exports.info = (req, res) => {
  res.json({ id: req.params.userID });
};
