import animate from 'tailwindcss-animate'

const token = (name) => `hsl(var(--${name}) / <alpha-value>)`

/** The panel's tokens (frontend/tailwind.config.js). @type {import('tailwindcss').Config} */
export default {
    darkMode: ['class'],
    content: ['./index.html', './src/**/*.{ts,tsx}'],
    theme: {
        extend: {
            colors: {
                border: token('border'),
                input: token('input'),
                background: token('background'),
                foreground: token('foreground'),
                primary: { DEFAULT: token('primary'), foreground: token('primary-foreground') },
                destructive: { DEFAULT: token('destructive'), foreground: token('destructive-foreground') },
                muted: { DEFAULT: token('muted'), foreground: token('muted-foreground') },
                card: { DEFAULT: token('card'), foreground: token('card-foreground') },
                popover: { DEFAULT: token('popover'), foreground: token('popover-foreground') },
                brand: token('brand-blue'),
            },
            fontFamily: { sans: ['Yekan', 'Vazirmatn', 'Tahoma', 'ui-sans-serif', 'system-ui', 'sans-serif'] },
        },
    },
    plugins: [animate],
}
