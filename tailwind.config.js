/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html','./src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        brand:   { DEFAULT:'#0B8284', dark:'#076B70', light:'#E8F4F3' },
        b2c:     { DEFAULT:'#0B8284', light:'#E8F4F3' },
        b2b:     { DEFAULT:'#059669', light:'#D1FAE5' },
        blue: {
          50:'#E8F4F3', 100:'#D5ECEA', 200:'#B3DEDB', 300:'#88C9C6',
          400:'#49A6A7', 500:'#0B8284', 600:'#097477', 700:'#08666A',
          800:'#0A5558', 900:'#0B4446', 950:'#0C3032',
        },
        indigo: {
          50:'#F0F5F5', 100:'#E1ECEB', 200:'#C6DBDA', 300:'#A1C3C2',
          400:'#6DA2A3', 500:'#3B8183', 600:'#286B6D', 700:'#205758',
          800:'#1A4547', 900:'#153638', 950:'#102B2D',
        },
      },
    },
  },
  plugins: [],
}
