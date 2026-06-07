/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        surface: {
          base: '#060d09',
          card: '#0c1510',
          elevated: '#111c15',
          border: 'rgba(255,255,255,0.06)',
        },
        accent: {
          green: '#22c55e',
          'green-dim': '#16a34a',
          'green-muted': '#166534',
        },
        text: {
          primary: '#f0fdf4',
          secondary: '#7a9e87',
          muted: '#4a6a55',
        },
      },
      boxShadow: {
        glow: '0 0 12px rgba(34,197,94,0.15)',
        'glow-sm': '0 0 6px rgba(34,197,94,0.10)',
      },
      keyframes: {
        'pulse-glow': {
          '0%, 100%': { opacity: '1' },
          '50%': { opacity: '0.4' },
        },
        'fade-up': {
          '0%': { transform: 'translateY(8px)', opacity: '0' },
          '100%': { transform: 'translateY(0)', opacity: '1' },
        },
      },
      animation: {
        'pulse-glow': 'pulse-glow 2s ease-in-out infinite',
        'fade-up': 'fade-up 0.3s ease-out forwards',
      },
    },
  },
  plugins: [],
};
