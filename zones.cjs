'use strict';
// Generic ISO 3166 alias pairs exported from .NET RegionInfo (no facility data).
const countries={"ABW":"AW","AFG":"AF","AGO":"AO","AIA":"AI","ALA":"AX","ALB":"AL","AND":"AD","ARE":"AE","ARG":"AR","ARM":"AM","ASM":"AS","ATG":"AG","AUS":"AU","AUT":"AT","AZE":"AZ","BDI":"BI","BEL":"BE","BEN":"BJ","BES":"BQ","BFA":"BF","BGD":"BD","BGR":"BG","BHR":"BH","BHS":"BS","BIH":"BA","BLM":"BL","BLR":"BY","BLZ":"BZ","BMU":"BM","BOL":"BO","BRA":"BR","BRB":"BB","BRN":"BN","BTN":"BT","BWA":"BW","CAF":"CF","CAN":"CA","CCK":"CC","CHE":"CH","CHL":"CL","CHN":"CN","CIV":"CI","CMR":"CM","COD":"CD","COG":"CG","COK":"CK","COL":"CO","COM":"KM","CPV":"CV","CRI":"CR","CUB":"CU","CUW":"CW","CXR":"CX","CYM":"KY","CYP":"CY","CZE":"CZ","DEU":"DE","DJI":"DJ","DMA":"DM","DNK":"DK","DOM":"DO","DZA":"DZ","ECU":"EC","EGY":"EG","ERI":"ER","ESP":"ES","EST":"EE","ETH":"ET","FIN":"FI","FJI":"FJ","FLK":"FK","FRA":"FR","FRO":"FO","FSM":"FM","GAB":"GA","GBR":"GB","GEO":"GE","GGY":"GG","GHA":"GH","GIB":"GI","GIN":"GN","GLP":"GP","GMB":"GM","GNB":"GW","GNQ":"GQ","GRC":"GR","GRD":"GD","GRL":"GL","GTM":"GT","GUF":"GF","GUM":"GU","GUY":"GY","HKG":"HK","HND":"HN","HRV":"HR","HTI":"HT","HUN":"HU","IDN":"ID","IMN":"IM","IND":"IN","IOT":"IO","IRL":"IE","IRN":"IR","IRQ":"IQ","ISL":"IS","ISR":"IL","ITA":"IT","JAM":"JM","JEY":"JE","JOR":"JO","JPN":"JP","KAZ":"KZ","KEN":"KE","KGZ":"KG","KHM":"KH","KIR":"KI","KNA":"KN","KOR":"KR","KWT":"KW","LAO":"LA","LBN":"LB","LBR":"LR","LBY":"LY","LCA":"LC","LIE":"LI","LKA":"LK","LSO":"LS","LTU":"LT","LUX":"LU","LVA":"LV","MAC":"MO","MAF":"MF","MAR":"MA","MCO":"MC","MDA":"MD","MDG":"MG","MDV":"MV","MEX":"MX","MHL":"MH","MKD":"MK","MLI":"ML","MLT":"MT","MMR":"MM","MNE":"ME","MNG":"MN","MNP":"MP","MOZ":"MZ","MRT":"MR","MSR":"MS","MTQ":"MQ","MUS":"MU","MWI":"MW","MYS":"MY","MYT":"YT","NAM":"NA","NCL":"NC","NER":"NE","NFK":"NF","NGA":"NG","NIC":"NI","NIU":"NU","NLD":"NL","NOR":"NO","NPL":"NP","NRU":"NR","NZL":"NZ","OMN":"OM","PAK":"PK","PAN":"PA","PCN":"PN","PER":"PE","PHL":"PH","PLW":"PW","PNG":"PG","POL":"PL","PRI":"PR","PRK":"KP","PRT":"PT","PRY":"PY","PSE":"PS","PYF":"PF","QAT":"QA","REU":"RE","ROU":"RO","RUS":"RU","RWA":"RW","SAU":"SA","SDN":"SD","SEN":"SN","SGP":"SG","SHN":"SH","SJM":"SJ","SLB":"SB","SLE":"SL","SLV":"SV","SMR":"SM","SOM":"SO","SPM":"PM","SRB":"RS","SSD":"SS","STP":"ST","SUR":"SR","SVK":"SK","SVN":"SI","SWE":"SE","SWZ":"SZ","SXM":"SX","SYC":"SC","SYR":"SY","TCA":"TC","TCD":"TD","TGO":"TG","THA":"TH","TJK":"TJ","TKL":"TK","TKM":"TM","TLS":"TL","TON":"TO","TTO":"TT","TUN":"TN","TUR":"TR","TUV":"TV","TWN":"TW","TZA":"TZ","UGA":"UG","UKR":"UA","UMI":"UM","URY":"UY","USA":"US","UZB":"UZ","VAT":"VA","VCT":"VC","VEN":"VE","VGB":"VG","VIR":"VI","VNM":"VN","VUT":"VU","WLF":"WF","WSM":"WS","XKK":"XK","YEM":"YE","ZAF":"ZA","ZMB":"ZM","ZWE":"ZW"};
// Regions where one UTC offset is shared by areas with different clock rules.
const zones={
  AU:{QL:'Australia/Brisbane',VI:'Australia/Melbourne',NS:'Australia/Sydney',WA:'Australia/Perth',
      NT:'Australia/Darwin',SA:'Australia/Adelaide',TA:'Australia/Hobart',AC:'Australia/Sydney'},
  US:{AZ:'America/Phoenix',HI:'Pacific/Honolulu'},
  CA:{SK:'America/Regina',YT:'America/Whitehorse',BC:'America/Vancouver',AB:'America/Edmonton',
      MB:'America/Winnipeg',QC:'America/Toronto',ON:'America/Toronto',NL:'America/St_Johns'}
};
function offsetCode(code){
  const idx='YXWVUTSRQPONZABCDEFGHIKLM'.indexOf(code?.[0])-12;
  if(!/^([A-IK-Z])[0-5][0-9]$/.test(code)||idx < -12)return null;
  return idx*60+(idx<0?-1:1)*Number(code.slice(1));
}
function daylight(year){
  const cache=new Map(),regions=new Map();
  function offsets(zone){
    if(cache.has(zone))return cache.get(zone);
    const fmt=new Intl.DateTimeFormat('en-GB',{timeZone:zone,timeZoneName:'longOffset'});
    const samples=[];
    for(let month=0;month<12;month++){
      const value=fmt.formatToParts(Date.UTC(year,month,15)).find(x=>x.type==='timeZoneName').value;
      const match=/GMT([+-])(\d\d):(\d\d)/.exec(value);
      samples.push(match?(match[1]==='-'?-1:1)*(Number(match[2])*60+Number(match[3])):0);
    }
    const result={standard:Math.min(...samples),changes:new Set(samples).size>1?'Y':'N'};
    cache.set(zone,result);
    return result;
  }
  return function(ap){
    const cc=countries[ap.country_3letter],min=offsetCode(ap.time_zone);
    if(!cc||min==null)return ' ';
    if(!regions.has(cc)){
      const locale=new Intl.Locale('und-'+cc);
      regions.set(cc,(locale.getTimeZones?.()??locale.timeZones??[]).map(offsets));
    }
    const candidates=regions.get(cc);
    const matches=candidates.filter(x=>x.standard===min);
    const choices=new Set((matches.length?matches:candidates).map(x=>x.changes));
    if(choices.size===1)return [...choices][0];
    const zone=zones[cc]?.[ap.state_2letter];
    if(zone)return offsets(zone).changes;
    if(cc==='US'&&ap.state_2letter)return 'Y';
    return ' ';
  };
}
module.exports={daylight,offsetCode};

