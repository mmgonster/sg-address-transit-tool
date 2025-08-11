// server.js — 完整可替换文件
const express = require('express');
const fetch = require('node-fetch');
const app = express();
app.use(express.json());
app.use(express.static('public'));

const PORT = 3000;
const DEFAULT_ORIGIN = 'Kovan MRT Station, Singapore';

// 快速测试时可直接写死 key（如果你更愿意用环境变量，可改为 process.env.GOOGLE_MAPS_API_KEY）
const API_KEY = process.env.GOOGLE_MAPS_API_KEY || 'AIzaSyBuyiz3EiZmiTpXzuFJwW2Y52R7t2Yoq3o';

/* ---------------------------
   词典与工具函数（可逐步扩充）
   --------------------------- */

// 地名/街道映射（小写键）
const placeMap = {
  'choa chu kang': '蔡厝港',
  'yew mei green': '怡美格林',
  // 若需更多地址名，按格式添加
};

// 站名与线路映射（保留英文原名作括注）
const stationMap = {
  'Kovan': '高文',
  'Serangoon': '实龙岗',
  'Bishan': '碧山',
  'Yew Tee': '裕智', // 若你偏好其它翻译可改
};
const lineMap = {
  'North East Line': '东北线',
  'Circle Line': '环线',
  'North South Line': '南北线',
  // 更多线路映射可以继续加
};

// 月份与星期映射
const monthMap = {
  jan: '1月', feb: '2月', mar: '3月', apr: '4月', may: '5月', jun: '6月',
  jul: '7月', aug: '8月', sep: '9月', oct: '10月', nov: '11月', dec: '12月'
};
const weekdayMap = {
  mon: '周一', tue: '周二', wed: '周三', thu: '周四', fri: '周五', sat: '周六', sun: '周日'
};

// 英文常用短语替换（说明/指示）
function simpleWordTranslate(text) {
  if (!text) return '';
  return text
    .replace(/\bwash\b/gi, '清洗')
    .replace(/\bkitchen\b/gi, '厨房')
    .replace(/\btoilet(s)?\b/gi, '卫生间')
    .replace(/\bbedrooms?\b/gi, '卧室')
    .replace(/\band\b/gi, '和')
    .replace(/-/g, '')
    .replace(/\bflat\b/gi, '单元')
    .trim();
}

// 把像 "2b2b"、"2b1b" 这种房源写法转换为中文 "2室2卫"
function expandListingShortcuts(text) {
  if (!text) return text;
  // 处理例如 "2b2b" / "3b2b" / "2bd/2ba" / "2BR 2BA"
  let s = text;
  s = s.replace(/(\d+)\s*b\s*(\d+)\s*b/ig, (m, p1, p2) => `${p1}室${p2}卫`);
  s = s.replace(/(\d+)\s*br\s*(\d+)\s*ba/ig, (m, p1, p2) => `${p1}室${p2}卫`);
  s = s.replace(/(\d+)b\/(\d+)b/ig, (m, p1, p2) => `${p1}室${p2}卫`);
  // 单独 "2b" 当作2房
  s = s.replace(/(\d+)\s*b\b/ig, (m, p1) => `${p1}室`);
  return s;
}

// 把距离单位英文 -> 中文（保留数值）
function localizeDistance(text) {
  if (!text) return text;
  return text.replace(/\bkm\b/gi, '公里').replace(/\bm\b/gi, '米');
}

// 把 HTML 指令清理并替换关键词
function cleanInstruction(text) {
  if (!text) return text;
  let s = text.replace(/<[^>]+>/g, ''); // 去掉 HTML
  s = s.replace(/\bWalk to\b/gi, '步行至');
  s = s.replace(/\bTake\b/gi, '乘坐');
  s = s.replace(/\bSubway\b/gi, '地铁');
  s = s.replace(/\bbus\b/gi, '公交');
  s = s.replace(/\bstation\b/gi, '站');
  s = s.replace(/\bvia\b/gi, '途径');
  return s;
}

// 把英文的站名和线路名替换为中文并保留原文（如果有映射）
function translateNames(text) {
  if (!text) return text;
  // 先替换线路（避免把线名当站名替换）
  for (const [en, zh] of Object.entries(lineMap)) {
    const re = new RegExp(en, 'gi');
    text = text.replace(re, `${zh}（${en}）`);
  }
  // 再替换站名
  for (const [en, zh] of Object.entries(stationMap)) {
    const re = new RegExp(`\\b${en}\\b`, 'g');
    text = text.replace(re, `${zh}（${en}）`);
  }
  // 城镇 / 街道映射（小写匹配）
  for (const [en, zh] of Object.entries(placeMap)) {
    const re = new RegExp(en, 'gi');
    text = text.replace(re, `${zh}（${capitalizeWords(en)}）`);
  }
  return text;
}

function capitalizeWords(s){
  return s.split(' ').map(w => w.charAt(0).toUpperCase()+w.slice(1)).join(' ');
}

/* ---------------------------
   地址解析与格式化
   --------------------------- */

function extractAddressAndInstructions(text) {
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l.length > 0);
  const postalRegex = /S?\d{6}/i;
  const blkRegex = /blk\s*\d+|block\s*\d+/i;
  // address likely in line that contains street-like pattern or postal
  const addressLineIndex = lines.findIndex(l =>
    postalRegex.test(l) || blkRegex.test(l) ||
    /\d+\s+[A-Za-z ]+(Street|St|Road|Rd|Avenue|Ave|Walk|Drive|Dr|Lane|Ln|Green|Place|Close|Terrace|Crescent)/i
  );

  let address = '';
  let instructions = '';
  if (addressLineIndex !== -1) {
    address = lines[addressLineIndex];
    if (addressLineIndex + 1 < lines.length && /#\d{2}-\d{2}|#\d+/.test(lines[addressLineIndex + 1])) {
      address += ' ' + lines[addressLineIndex + 1];
    }
    instructions = lines.filter((_, idx) => idx !== addressLineIndex && idx !== addressLineIndex + 1).join(' ');
  } else {
    address = lines[0] || '';
    instructions = lines.slice(1).join(' ');
  }
  return { address, instructions };
}

// 改写地址顺序，提升 Google 识别率
function reformatAddressForGoogle(address) {
  if (!address) return '';

  // 抽取 unit #xx-xx
  let unitMatch = address.match(/(#\d{2}-\d{2}|#\d+)/);
  let unit = unitMatch ? unitMatch[0] : '';

  let addrNoUnit = unit ? address.replace(unit, '').trim() : address;
  const parts = addrNoUnit.split(/\s+/);

  const choaIdx = parts.findIndex(p => /choa/i.test(p));
  const northIdx = parts.findIndex(p => /^north$/i.test(p));
  let northNumber = '';
  if (northIdx !== -1 && parts.length > northIdx + 1) {
    const possibleNumber = parts[northIdx + 1];
    if (/^\d+$/.test(possibleNumber)) northNumber = possibleNumber;
  }

  const houseNum = parts[0].match(/\d+/) ? parts[0] : '';
  let streetNameParts = [];
  if (northIdx > -1 && choaIdx > -1) {
    let start = 1;
    let end = Math.min(northIdx, choaIdx);
    streetNameParts = parts.slice(start, end);
  } else if (northIdx > -1) {
    streetNameParts = parts.slice(1, northIdx);
  } else if (choaIdx > -1) {
    streetNameParts = parts.slice(1, choaIdx);
  } else {
    streetNameParts = parts.slice(1);
  }
  const streetName = streetNameParts.join(' ');

  let newAddress = '';
  if (houseNum) newAddress += houseNum + ' ';
  if (streetName) newAddress += streetName + ', ';
  if (northNumber) newAddress += `North ${northNumber}, `;
  else if (northIdx > -1) newAddress += 'North, ';
  if (choaIdx > -1) newAddress += 'Choa Chu Kang, ';
  newAddress += 'Singapore';
  if (unit) newAddress += ' ' + unit;

  return newAddress.trim();
}

/* ---------------------------
   翻译：地址 & 说明（日期、缩写、房源缩写等）
   --------------------------- */

function translateAddressToChinese(address) {
  if (!address) return '';
  // 尝试分解
  // 例: "56 Choa Chu Kang North 6 Yew Mei Green #04-28"
  // 目标: "56 蔡厝港 北6 区 怡美格林 #04-28"（并保留英文）
  const unitMatch = address.match(/(#\d{2}-\d{2}|#\d+)/);
  const unit = unitMatch ? unitMatch[0] : '';

  // 删除unit后以空格分割
  const addrNoUnit = unit ? address.replace(unit, '').trim() : address;
  const parts = addrNoUnit.split(/\s+/);

  // 找 house number
  const house = parts[0].match(/^\d+/) ? parts[0] : '';
  // 查找 "Choa" 关键词位置
  const choaIdx = parts.findIndex(p => /choa/i.test(p));
  const northIdx = parts.findIndex(p => /^north$/i.test(p));
  let northNumber = '';
  if (northIdx !== -1 && parts.length > northIdx + 1) {
    const pn = parts[northIdx + 1];
    if (/^\d+$/.test(pn)) northNumber = pn;
  }

  // 尝试提取街道（在 house 后到 north 或 choa 之前）
  let streetParts = [];
  if (choaIdx > -1) {
    streetParts = parts.slice(choaIdx + (northIdx > -1 && choaIdx < northIdx ? 0 : 0)); // fallback
  }
  // 更简单：把最后出现的几个单词当做street candidate
  streetParts = parts.slice(1).filter((_, idx) => {
    // 排除 "North" 和数字
    const i = idx + 1;
    if (/^north$/i.test(parts[i])) return false;
    if (/^\d+$/.test(parts[i])) return false;
    if (/choa/i.test(parts[i])) return false;
    return true;
  });

  const streetName = streetParts.join(' ').trim();

  // map 映射
  let neighborhoodChinese = '';
  if (choaIdx > -1) neighborhoodChinese = placeMap['choa chu kang']; // 蔡厝港
  let streetChinese = '';
  if (streetName) {
    const key = streetName.toLowerCase();
    if (placeMap[key]) streetChinese = placeMap[key];
    else streetChinese = streetName; // fallback: 保留原文
  }

  // 组合中文地址（尽量自然）
  let result = '';
  if (house) result += `${house} `;
  if (neighborhoodChinese) {
    if (northNumber) result += `${neighborhoodChinese} 北${northNumber}区 `;
    else result += `${neighborhoodChinese} `;
  } else if (northNumber) {
    result += `北${northNumber}区 `;
  }
  if (streetChinese) result += `${streetChinese} `;
  if (unit) result += `${unit}`;
  // 如果没有可读中文成分，就返回原文并附注"Singapore"
  if (!result.trim()) return address + (address.toLowerCase().includes('singapore') ? '' : ', Singapore');
  return result.trim();
}

function translateInstructionsToChinese(text) {
  if (!text) return '';

  // 先处理房源缩写、单词替换
  let s = expandListingShortcuts(text);
  s = simpleWordTranslate(s);

  // 把日期格式例如 "13 Aug Wed" -> "8月13日（周三）"
  // 支持：d MMM (Weekday) 或 d MMM 或 MMM d
  s = s.replace(/(\b\d{1,2})\s*(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\b\s*(Mon|Tue|Wed|Thu|Fri|Sat|Sun)?/ig,
    (m, d, mon, wd) => {
      const monKey = mon.toLowerCase().slice(0,3);
      const day = parseInt(d, 10);
      const monZh = monthMap[monKey] || mon;
      const weekdayShort = wd ? weekdayMap[wd.toLowerCase().slice(0,3)] : '';
      return weekdayShort ? `${monZh}${day}日（${weekdayShort}）` : `${monZh}${day}日`;
    });

  // 也处理形如 "Aug 13 Wed"
  s = s.replace(/(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s*(\d{1,2})\s*(Mon|Tue|Wed|Thu|Fri|Sat|Sun)?/ig,
    (m, mon, d, wd) => {
      const monKey = mon.toLowerCase().slice(0,3);
      const monZh = monthMap[monKey] || mon;
      const day = parseInt(d,10);
      const weekdayShort = wd ? weekdayMap[wd.toLowerCase().slice(0,3)] : '';
      return weekdayShort ? `${monZh}${day}日（${weekdayShort}）` : `${monZh}${day}日`;
    });

  // 小范围清理：多余空格、逗号风格
  s = s.replace(/\s+,/g, ',').replace(/\s{2,}/g,' ').trim();

  return s;
}

/* ---------------------------
   Directions -> 中文化处理
   --------------------------- */

function parseDirectionsToChinese(directionsJson) {
  if (!directionsJson.routes || directionsJson.routes.length === 0) {
    return '未找到可用的路线信息。';
  }

  const legs = directionsJson.routes[0].legs;
  const leg = legs[0];
  const steps = leg.steps;
  let parts = [];

  for (const step of steps) {
    if (step.travel_mode === 'WALKING') {
      let instr = step.html_instructions ? step.html_instructions.replace(/<[^>]+>/g,'') : '';
      instr = cleanInstruction(instr);
      const dist = localizeDistance(step.distance && step.distance.text ? step.distance.text : '');
      parts.push(`${dist}，${instr}`.replace(/，$/,''));
    } else if (step.travel_mode === 'TRANSIT') {
      const details = step.transit_details || {};
      const line = (details.line && (details.line.name || details.line.short_name)) || '';
      const vehicle = (details.line && details.line.vehicle && details.line.vehicle.name) || '交通工具';
      const dep = (details.departure_stop && details.departure_stop.name) || '';
      const arr = (details.arrival_stop && details.arrival_stop.name) || '';
      const numStops = details.num_stops != null ? details.num_stops : '';
      const depTime = details.departure_time && details.departure_time.text ? `（发车 ${details.departure_time.text}）` : '';
      const arrTime = details.arrival_time && details.arrival_time.text ? `（到达 ${details.arrival_time.text}）` : '';
      let lineDisplay = line ? line : '';
      // 翻译线路与站名
      let combined = `乘坐${vehicle}${ lineDisplay ? `【${lineDisplay}】` : '' }，从【${dep}】到【${arr}】${numStops ? `，共${numStops}站` : ''}`;
      if (depTime) combined += depTime;
      if (arrTime) combined += arrTime;
      // 清理并翻译地名/线路
      combined = cleanInstruction(combined);
      combined = translateNames(combined);
      parts.push(combined);
    }
  }

  // 最后把所有段合并并统一翻译站名/线路中的英文
  let full = parts.join('，然后，');
  full = translateNames(full);
  // 把英制距离/单位本地化
  full = full.replace(/\bkm\b/gi, '公里').replace(/\bm\b/gi, '米');

  return full;
}

/* ---------------------------
   主路由
   --------------------------- */

app.post('/process_text', async (req, res) => {
  try {
    const input_text = req.body.input_text || '';
    console.log('收到请求，body:', req.body);

    // 解析地址与说明
    const { address, instructions } = extractAddressAndInstructions(input_text);
    console.log('解析出的地址:', address);
    console.log('解析出的说明:', instructions);

    // 翻译与格式化
    const address_chinese = translateAddressToChinese(address);
    const instructions_chinese = translateInstructionsToChinese(instructions);

    // 用 reformatAddressForGoogle 增强 Geocode 识别率
    const formattedAddress = reformatAddressForGoogle(address);
    console.log('格式化传给 Google 的地址:', formattedAddress);

    // 调用 Geocoding
    const geocodeUrl = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(formattedAddress)}&region=sg&key=${API_KEY}`;
    console.log('调用 Google Geocode API:', geocodeUrl);
    const geoResp = await fetch(geocodeUrl);
    const geoJson = await geoResp.json();
    console.log('Google Geocode 返回 status:', geoJson.status);

    if (!geoJson.results || geoJson.results.length === 0 || geoJson.status !== 'OK') {
      return res.json({
        address_chinese: address_chinese || `【中文地址】${address}`,
        instructions_chinese: instructions_chinese || `【中文说明】${instructions}`,
        transit_directions_chinese: '无法通过 Google Geocoding 识别地址，请确认输入。'
      });
    }

    const destination = geoJson.results[0].formatted_address;
    console.log('Google 解析的目的地（formatted_address）:', destination);

    // 获取公共交通路线
    const directionsUrl = `https://maps.googleapis.com/maps/api/directions/json?origin=${encodeURIComponent(DEFAULT_ORIGIN)}&destination=${encodeURIComponent(destination)}&mode=transit&region=sg&key=${API_KEY}`;
    console.log('调用 Google Directions API:', directionsUrl);
    const dirResp = await fetch(directionsUrl);
    const dirJson = await dirResp.json();
    console.log('Google Directions 返回 status:', dirJson.status);

    if (!dirJson.routes || dirJson.routes.length === 0 || dirJson.status !== 'OK') {
      return res.json({
        address_chinese: `【中文地址】${destination}`,
        instructions_chinese,
        transit_directions_chinese: '无法找到公共交通路线，请确认地址或稍后重试。'
      });
    }

    const transit_directions_chinese = parseDirectionsToChinese(dirJson);

    // 返回：简洁、中文优先（并带适当原文括注）
    return res.json({
      address_chinese: address_chinese || `【中文地址】${destination}`,
      instructions_chinese,
      transit_directions_chinese
    });

  } catch (err) {
    console.error('服务器内部错误:', err);
    res.status(500).json({ error: '服务器内部错误，请稍后重试。' });
  }
});

app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
