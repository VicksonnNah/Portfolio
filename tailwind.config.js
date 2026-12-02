// Builds css/tailwind.css from the classes used in the HTML and JS.
// Rebuild after adding new Tailwind classes:
//   npx tailwindcss@3 -i css/tailwind.input.css -o css/tailwind.css --minify
module.exports = {
  content: ['./*.html', './js/*.js'],
  theme: { extend: {} },
  plugins: [],
};
