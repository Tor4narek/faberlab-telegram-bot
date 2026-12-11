const params = new URLSearchParams(location.search);
const name = params.get('tool')?.trim();
const title = params.get('title')?.trim();
const screenshot = params.get('screenshot')?.trim();
if (name) document.getElementById('tool-name').textContent = name;
if (title) document.getElementById('cover-title').textContent = title;
if (screenshot) {
  const image = document.getElementById('tool-screenshot');
  image.onload = () => { document.getElementById('placeholder').hidden = true; image.hidden = false; };
  image.src = screenshot;
}
const heading = document.getElementById('cover-title');
while (heading.scrollHeight > heading.clientHeight && parseFloat(getComputedStyle(heading).fontSize) > 48) {
  heading.style.fontSize = `${parseFloat(getComputedStyle(heading).fontSize) - 2}px`;
}
