const root = document.getElementById('root');

function el(tag, props = {}, ...children) {
  const e = document.createElement(tag);
  Object.entries(props).forEach(([k,v]) => {
    if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2).toLowerCase(), v);
    else e.setAttribute(k, v);
  });
  children.flat().forEach(c => {
    e.append(typeof c === 'string' ? document.createTextNode(c) : c);
  });
  return e;
}

const textarea = el('textarea', { placeholder: '在此粘贴包含地址和指示的混合英文文本，例如:\n56 Choa Chu Kang North 6 Yew Mei Green #04-28\n13 Aug Wed\n-wash Kitchen, 3 Bedrooms and Toilets' });
const submitBtn = el('button', { onclick: onSubmit }, '翻译并规划路线');
const resultBox = el('div', { class: 'result', style: 'display:none' },
  el('div', { class: 'address', id: 'addr' }, ''),
  el('div', { class: 'inst', id: 'instr' }, ''),
  el('div', { id: 'steps' }, '')
);

root.append(el('h1', {}, '地址翻译与公交导航'), textarea, submitBtn, resultBox,
  el('div', { style: 'margin-top:12px; font-size:14px; color:#666' }, '起点：Kovan MRT Station（高文地铁站）。'));

async function onSubmit() {
  const input_text = textarea.value.trim();
  if (!input_text) return alert('请输入文本。');
  submitBtn.disabled = true;
  submitBtn.textContent = '处理中...';
  try {
    const resp = await fetch('/api/process_text', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ input_text })
    });
    const j = await resp.json();
    if (j.error) { alert('错误：' + j.error); return; }
    document.getElementById('addr').textContent = j.address_chinese || '无法识别地址';
    document.getElementById('instr').textContent = j.instructions_chinese || '';
    const stepsDiv = document.getElementById('steps');
    stepsDiv.innerHTML = '';
    if (j.transit_directions_chinese && j.transit_directions_chinese.length > 0) {
      j.transit_directions_chinese.forEach(s => {
        stepsDiv.appendChild(el('div', { class: 'step' }, s));
      });
    } else if (j.warning) {
      stepsDiv.appendChild(el('div', { class: 'step' }, j.warning));
    } else {
      stepsDiv.appendChild(el('div', { class: 'step' }, '未找到公共交通路线。'));
    }
    resultBox.style.display = 'block';
  } catch (err) {
    console.error(err);
    alert('服务器错误，请查看控制台。');
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = '翻译并规划路线';
  }
}
