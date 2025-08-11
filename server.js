const express = require('express');
const fetch = require('node-fetch');
const app = express();
app.use(express.json());

const PORT = 3000;
const DEFAULT_ORIGIN = 'Kovan MRT Station, Singapore';

// 这里填入你自己的 Google Maps API KEY
const API_KEY = process.env.GOOGLE_MAPS_API_KEY;
if (!API_KEY) {
  console.error('请先设置 GOOGLE_MAPS_API_KEY');
  process.exit(1);
}

// 日期、月份、星期中文替换字典
const dateDict = {
  "Jan": "1月", "Feb": "2月", "Mar": "3月", "Apr": "4月",
  "May": "5月", "Jun": "6月", "Jul": "7月", "Aug": "8月",
  "Sep": "9月", "Oct": "10月", "Nov": "11月", "Dec": "12月",

  "Mon": "周一", "Tue": "周二", "Wed": "周三", "Thu": "周四",
  "Fri": "周五", "Sat": "周六", "Sun": "周日",
};

// 路线和地址翻译字典（含更多地铁线路和站点）
const transitNameDict = {
  // 基础交通工具
  "Walk to": "步行至",
  "walk to": "步行至",
  "Subway": "地铁",
  "subway": "地铁",
  "Bus": "公交",
  "bus": "公交",

  // 地铁线路（主要线路）
  "North East Line": "东北线",
  "Circle Line": "环线",
  "North South Line": "南北线",
  "Downtown Line": "市区线",
  "East West Line": "东西线",
  "Thomson-East Coast Line": "汤申-东海岸线",
  "Bukit Panjang LRT": "武吉班让轻轨",
  "Sengkang LRT": "盛港轻轨",
  "Punggol LRT": "榜鹅轻轨",

  // 主要地铁站（含更多）
  "Kovan": "高文",
  "Little India": "小印度",
  "Serangoon": "实龙岗",
  "Bishan": "碧山",
  "Yew Tee": "裕智",
  "Hume": "休姆",
  "Buona Vista": "好视城",
  "Paya Lebar": "巴耶利峇",
  "Tampines": "淡滨尼",
  "Changi Airport": "樟宜机场",
  "HarbourFront": "港湾",
  "Marina Bay": "滨海湾",
  "Outram Park": "欧南园",
  "Raffles Place": "莱佛士坊",
  "Dhoby Ghaut": "多美歌",
  "Orchard": "乌节",
  "Ang Mo Kio": "宏茂桥",
  "Jurong East": "裕廊东",
  "Pasir Ris": "巴西立",
  "Tiong Bahru": "中峇鲁",
  "Queenstown": "女皇镇",
  "Bedok": "勿洛",
  "Clementi": "金文泰",
  "Novena": "诺维娜",
  "Newton": "纽顿",
  "Buangkok": "邦谷",
  "Farrer Park": "法拉公园",
  "Kallang": "加冷",
  "Yishun": "义顺",
  "Sengkang": "盛港",
  "Punggol": "榜鹅",
  "Choa Chu Kang": "蔡厝港",
  "Bukit Batok": "武吉巴督",
  "Bukit Timah": "武吉知马",
  "Boon Lay": "文礼",
  "Lentor": "伦多",
  "Mayflower": "五月花",
  "Sungei Kadut": "双溪加督",
  "Gul Circle": "加冷环线",
  "Marina South Pier": "滨海南码头",
  "Downtown": "市中心",

  // 公交站（示例）
  "Heavy Veh Pk": "重型车辆停放区",
  "Hume Stn Exit 1": "休姆地铁站出口1",

  // 时间相关
  "AM": "上午",
  "PM": "下午",
  "depart": "发车",
  "arrive": "到达",
};

// 纯文本中日期、月份、星期替换
function translateDates(text) {
  for (const [eng, chi] of Object.entries(dateDict)) {
    const re = new RegExp('\\b' + eng + '\\b', 'gi');
    text = text.replace(re, chi);
  }
  return text;
}

// 批量替换路线中的英文关键词为中文
function translateTransitText(text) {
  for (const [eng, chi] of Object.entries(transitNameDict)) {
    const re = new RegExp(eng.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&'), 'gi');
    text = text.replace(re, chi);
  }
  return text;
}

function translateStationName(name) {
  return transitNameDict[name] || name;
}

function translateLineName(name) {
  return transitNameDict[name] || name;
}

function translateVehicleName(name) {
  return transitNameDict[name] || name;
}

// 简单示例地址重组函数
function reformatAddress(address) {
  const regex = /^(\d+)\s+Choa Chu Kang North (\d+)\s+(.*)#?(\S*)/i;
  const m = address.match(regex);
  if (m) {
    const unit = m[4] ? `#${m[4]}` : '';
    return `${m[1]} North ${m[2]}, Choa Chu Kang, Singapore ${unit}`.trim();
  }
  return address + ', Singapore';
}

// 简单翻译说明文本
function translateToChinese(text) {
  let result = text
    .replace(/wash/gi, '清洗')
    .replace(/kitchen/gi, '厨房')
    .replace(/bedrooms?/gi, '卧室')
    .replace(/toilets?/gi, '卫生间')
    .replace(/and/gi, '和')
    .replace(/-/g, '')
    .trim();
  result = translateDates(result);
  return result;
}

// 解析Google Directions的结果，生成中文路线说明
function parseDirectionsToChinese(directionsJson) {
  if (!directionsJson.routes || directionsJson.routes.length === 0) {
    return '未找到可用的路线信息。';
  }

  const steps = directionsJson.routes[0].legs[0].steps;
  let result = [];

  steps.forEach(step => {
    if (step.travel_mode === 'WALKING') {
      let walkInstr = step.html_instructions.replace(/<[^>]+>/g, '');
      // 单独替换 Walk to
      walkInstr = walkInstr.replace(/Walk to/gi, '步行至');
      result.push(`步行约${step.distance.text}，${walkInstr}`);
    } else if (step.travel_mode === 'TRANSIT') {
      const line = step.transit_details.line;
      const vehicleNameRaw = line.vehicle.name || '交通工具';
      const lineNameRaw = line.name || line.short_name || '';
      const depStopRaw = step.transit_details.departure_stop.name;
      const arrStopRaw = step.transit_details.arrival_stop.name;
      const numStops = step.transit_details.num_stops;
      const depTime = step.transit_details.departure_time ? step.transit_details.departure_time.text : '';
      const arrTime = step.transit_details.arrival_time ? step.transit_details.arrival_time.text : '';

      const vehicleName = translateVehicleName(vehicleNameRaw);
      const lineName = translateLineName(lineNameRaw);
      const depStop = translateStationName(depStopRaw);
      const arrStop = translateStationName(arrStopRaw);

      // 车辆类型前缀简化判断
      let vehiclePrefix = '';
      if (/subway/i.test(vehicleNameRaw)) vehiclePrefix = '地铁';
      else if (/bus/i.test(vehicleNameRaw)) vehiclePrefix = '公交';

      let segment = `乘坐${vehiclePrefix}${lineName}【${lineName}】，从【${depStop}】到【${arrStop}】，共${numStops}站`;
      if (depTime && arrTime) {
        segment += `（发车 ${depTime}）（到达 ${arrTime}）`;
      }
      result.push(segment);
    }
  });

  return result.join('，然后，');
}

app.post('/process_text', async (req, res) => {
  try {
    const { input_text } = req.body;
    console.log('收到请求，body:', req.body);

    const lines = input_text.trim().split('\n').map(l => l.trim()).filter(l => l);
    const addressRaw = lines[0] || '';
    const instructionsRaw = lines.slice(1).join(' ') || '';

    console.log('接收到的 input_text:', input_text);
    console.log('解析出的地址:', addressRaw);
    console.log('解析出的说明:', instructionsRaw);

    const reformattedAddress = reformatAddress(addressRaw);
    console.log('Reformatted address:', reformattedAddress);

    const geocodeUrl = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(reformattedAddress)}&region=sg&key=${API_KEY}`;
    console.log('调用 Google Geocode API 地址:', geocodeUrl);
    const geocodeResp = await fetch(geocodeUrl);
    const geocodeJson = await geocodeResp.json();
    console.log('Google Geocode 返回:', JSON.stringify(geocodeJson, null, 2));

    if (geocodeJson.status !== 'OK' || !geocodeJson.results || geocodeJson.results.length === 0) {
      return res.json({
        address_chinese: `【中文地址】${addressRaw}`,
        instructions_chinese: `【中文说明】${translateToChinese(instructionsRaw)}`,
        transit_directions_chinese: '无法通过 Google Geocoding 识别地址，请确认输入。'
      });
    }

    const destAddress = geocodeJson.results[0].formatted_address;
    console.log('Google 解析的目的地:', destAddress);

    const directionsUrl = `https://maps.googleapis.com/maps/api/directions/json?origin=${encodeURIComponent(DEFAULT_ORIGIN)}&destination=${encodeURIComponent(destAddress)}&mode=transit&region=sg&key=${API_KEY}`;
    console.log('调用 Google Directions API 地址:', directionsUrl);
    const directionsResp = await fetch(directionsUrl);
    const directionsJson = await directionsResp.json();
    console.log('Google Directions 返回:', JSON.stringify(directionsJson, null, 2));

    if (directionsJson.status !== 'OK') {
      return res.json({
        address_chinese: `【中文地址】${destAddress}`,
        instructions_chinese: `【中文说明】${translateToChinese(instructionsRaw)}`,
        transit_directions_chinese: '无法找到公共交通路线，请确认地址或稍后重试。'
      });
    }

    let transit_directions_chinese = parseDirectionsToChinese(directionsJson);
    transit_directions_chinese = translateTransitText(transit_directions_chinese);

    return res.json({
      address_chinese: `【中文地址】${destAddress}`,
      instructions_chinese: `【中文说明】${translateToChinese(instructionsRaw)}`,
      transit_directions_chinese
    });
  } catch (err) {
    console.error('服务器内部错误:', err);
    res.status(500).json({ error: '服务器内部错误，请稍后重试。' });
  }
});

app.use(express.static('public'));

app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
