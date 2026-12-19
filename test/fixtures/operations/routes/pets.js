// The module resolver loads every operation when installing the router.
function unused() {
  throw new Error('Unexpected pets operation');
}
module.exports = {
  'pets#list': unused,
  'pets#create': unused,
  'pets#delete': unused,
  'pets#pet': unused,
  'pets#petPhotos': unused,
  list: unused,
  create: unused,
  pet: unused,
  delete: unused,
  petPhotos: unused,
};
