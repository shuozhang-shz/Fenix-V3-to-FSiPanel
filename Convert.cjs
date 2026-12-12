'use strict';
const fs = require('node:fs');
const path = require('node:path');
const {DatabaseSync} = require('node:sqlite');
const format = require('./format.json');
const {exportData} = require('./tables.cjs');
const schemaVersion = format.schema.match(/Version="([^"]+)"/)[1];
const status = message => console.log('STATUS=' + message);
const iso = date => date.toISOString().slice(0,10);
const pad = n => String(n).padStart(2,'0');
function validity(raw) {
  const s = String(raw);
  if (!/^\d{10}$/.test(s)) throw Error('Fenix V3 effective_fromto: ' + s);
  const end = new Date(Date.UTC(2000 + Number(s.slice(8)), Number(s.slice(6,8))-1, Number(s.slice(4,6))));
  const start = new Date(+end - 27*86400000);
  if (pad(start.getUTCDate())+pad(start.getUTCMonth()+1)+pad(end.getUTCDate())+pad(end.getUTCMonth()+1)!==s.slice(0,8)) throw Error('Fenix V3 invalid cycle dates: '+s);
  return [start,end];
}
function metadata(header,source,dir) {
  const {cycle,revision,creator,data_provider,effective_fromto} = header;
  if (!/^\d{4}$/.test(cycle)) throw Error('Invalid Fenix V3 cycle');
  const [start,end] = validity(effective_fromto);
  const now = new Date();
  const meta = {cycle:String(cycle),revision:String(Number(revision)||1),name:'FSiPanel',build:'1.0.1',
    provider:data_provider,manufacturerLong:String(creator||'').toUpperCase(),
    manufacturerShort:/navigraph/i.test(creator)?'NG':String(creator||'').slice(0,2).toUpperCase(),
    format:'custom',validityPeriod:iso(start)+'/'+iso(end),createdOn:now.toISOString().slice(0,19).replace('T',' ')+' UTC'};
  const date = d => pad(d.getUTCDate())+'/'+d.toLocaleDateString('en-US',{month:'short',timeZone:'UTC'}).toUpperCase()+'/'+d.getUTCFullYear();
  const txt = ['AIRAC cycle    : '+cycle,'Version        : '+meta.revision,'Valid (from/to): '+date(start)+' - '+date(end),'','','Source: '+creator+' / '+data_provider,'Fenix V3 to FSiPanel. Flight simulation only.',''].join('\r\n');
  const sidecar = path.join(path.dirname(source),'cycle_info.txt');
  let info = txt;
  if(fs.existsSync(sidecar) && fs.statSync(sidecar).isFile() && fs.statSync(sidecar).size<65536){
    const body=fs.readFileSync(sidecar,'utf8');
    if(body.startsWith(txt.split('\r\n\r\n')[0]+'\r\n')) info=body;
  }
  fs.writeFileSync(path.join(dir,'cycle_info.txt'),info);
  fs.writeFileSync(path.join(dir,'cycle.json'),JSON.stringify(meta,null,2).replace(/\n/g,'\r\n'));
  return {meta,now};
}
function convert(source,root) {
  const src = new DatabaseSync(source,{readOnly:true,allowExtension:false});
  let db,folder,stage;
  try {
    const header = src.prepare('SELECT * FROM tbl_hdr_header').get();
    if(!header || !src.prepare('SELECT 1 FROM tbl_pa_airports LIMIT 1').get()) throw Error('Invalid Fenix V3 database');
    fs.mkdirSync(root,{recursive:true});
    folder=fs.mkdtempSync(path.join(root,'FSiPanel-'+String(header.cycle).replace(/\D/g,'')+'-'));
    stage=path.join(folder,'incomplete');
    fs.mkdirSync(stage);
    const {meta,now} = metadata(header,source,stage);
    const cycle = Number(meta.cycle);
    db=new DatabaseSync(path.join(stage,'fsipanel.rom'));
    db.exec('PRAGMA page_size=4096; PRAGMA temp_store=FILE; PRAGMA cache_size=-98304; BEGIN');
    const counts={},stmts={};
    for(const [name,fields] of Object.entries(format.tables)){
      db.exec('CREATE TABLE '+name+' ('+fields.join(',')+')');
      stmts[name]=db.prepare('INSERT INTO '+name+' VALUES('+fields.map(()=>'?').join(',')+')');
      counts[name]=0;
    }
    let nr=2;
    function put(table,row){
      if(table!=='CYCLE_INFO' && table!=='HDR_ROWS') row.push(++nr,cycle);
      try { stmts[table].run(...row); }
      catch(e){throw Error(table+' row '+(counts[table]+1)+' ('+row.length+' columns): '+e.message);}
      counts[table]++;
    }
    const stamp = pad(now.getUTCDate())+'/'+pad(now.getUTCMonth()+1)+'/'+now.getUTCFullYear()+' '+now.toISOString().slice(11,16);
    for (const [k,v] of Object.entries({'TIMESTAMP':stamp,'SCHEMA VERSION':schemaVersion,'SCHEMA CONTENT':format.schema,
      PREFIX:'NAV',SCHEMA:'Formats\\424-18.xml',CYCLE:meta.cycle,SOURCE:'sqlite '+path.basename(source),SEQUENCE:meta.revision.padStart(3,'0')}))
      put('CYCLE_INFO',['',k,v]);
    const report=exportData({rows:sql=>src.prepare(sql).iterate(),put,dir:stage,status,year:Number(meta.validityPeriod.slice(0,4))});
    const headerDate=pad(now.getUTCDate())+'-'+now.toLocaleDateString('en-US',{month:'short',timeZone:'UTC'}).toUpperCase()+'-'+now.getUTCFullYear()+now.toISOString().slice(11,19);
    const hdr='HDR01'+'dfdv2.pc'.padEnd(15)+meta.revision.padStart(3,'0')+'P0132'+String(nr).padStart(7,'0')+meta.cycle+'  '+headerDate+' '+meta.provider+'        ARINC-18_DFDv2';
    put('HDR_ROWS',[hdr.padEnd(132).slice(0,132)]);
    put('HDR_ROWS',['HDR02'.padEnd(132)]);
    status('正在建立数据库索引…');
    for(const sql of format.indexes)db.exec(sql);
    db.exec('COMMIT');
    status('正在校验导航数据库…');
    if(db.prepare('PRAGMA quick_check').get().quick_check!=='ok'||!counts.AIRPORT||!counts.RUNWAY||!counts.AIRPORT_PROCEDURE) throw Error('SQLite integrity check failed');
    db.close();db=null;
    const target=path.join(folder,'Navdata');
    fs.writeFileSync(path.join(folder,'conversion.json'),JSON.stringify({cycle:meta.cycle,counts,...report},null,2));
    fs.renameSync(stage,target);
    console.log(JSON.stringify({cycle:meta.cycle,counts,...report}));
    status('正在创建独立安装包…');
    try {
      const installer=require('./pack.cjs').pack(target,status);
      console.log('INSTALLER_READY='+installer);
    } catch(error){
      console.error('PACK_FAILED='+target);
      throw error;
    }
    console.log('PACKAGE_READY='+target);
    return target;
  }catch(e){
    if(db){try{db.close();}catch{}}
    if(stage && folder && path.dirname(stage)===folder && path.basename(stage)==='incomplete')
      fs.rmSync(stage,{recursive:true,force:true});
    if(folder){try{fs.rmdirSync(folder);}catch{}}
    throw e;
  }finally{src.close();}
}
if(require.main===module){
  try {
    const [command,...args]=process.argv.slice(2);
    const opt={};
    for(let i=0;i<args.length;i+=2){
      if(!['--db','--out'].includes(args[i])||!args[i+1])throw Error('Invalid argument: '+args[i]);
      opt[args[i]]=args[i+1];
    }
    if(command!=='convert'||!opt['--db'])throw Error('Usage: convert --db input.s3db [--out output]');
    convert(path.resolve(opt['--db']),path.resolve(opt['--out']||path.join(__dirname,'output')));
  }catch(e){console.error(e.stack);process.exitCode=1;}
}
module.exports={convert,validity};
