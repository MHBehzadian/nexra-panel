(function () {
    try {
        var saved = localStorage.getItem('theme')
        if (saved ? saved === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches) {
            document.documentElement.classList.add('dark')
            document.querySelector('meta[name=theme-color]').content = '#080e18'
        }
    } catch (e) { }
})()
