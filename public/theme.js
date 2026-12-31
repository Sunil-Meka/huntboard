document.documentElement.dataset.theme = localStorage.getItem('theme') ?? 'dark';
if (localStorage.getItem('private') === '1') document.documentElement.classList.add('private');
