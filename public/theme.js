const saved = localStorage.getItem('theme');
if (saved) document.documentElement.dataset.theme = saved;
if (localStorage.getItem('private') === '1') document.documentElement.classList.add('private');
