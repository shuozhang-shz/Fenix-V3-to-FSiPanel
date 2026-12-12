'use strict';
// Standalone Windows installer with a standard ZIP (absolute offsets).
// The ZIP comment covers the launcher and the data with a SHA-256 checksum.
const fs=require('node:fs'),path=require('node:path'),z=require('node:zlib'),crypto=require('node:crypto');
const files=['cycle.json','cycle_info.txt','fsipanel.rom','ints.txt','navs.txt','stars.txt'];
function pack(dir,status=()=>{}){
  const {cycle,validityPeriod:period}=JSON.parse(fs.readFileSync(path.join(dir,'cycle.json'),'utf8'));
  if(!/^\d{4}$/.test(cycle)||!/^\d{4}-\d\d-\d\d\/\d{4}-\d\d-\d\d$/.test(period))throw Error('Invalid cycle metadata');
  const dest=path.join(path.dirname(dir),'FSIPANEL_'+cycle+'.exe');
  if(fs.existsSync(dest))throw Error('File already exists: '+dest);
  const temp=dest+'.'+crypto.randomUUID()+'.partial';
  const hash=crypto.createHash('sha256'),entries=[],block=Buffer.allocUnsafe(4*1024*1024);
  let fd,position=0;
  function put(buf,digest=true){
    if(position+buf.length>=0xffffffff)throw Error('Installer too large for ZIP32');
    for(let n=0;n<buf.length;){
      const count=fs.writeSync(fd,buf,n,buf.length-n);
      if(!count)throw Error('Write failed');
      n+=count;
    }
    position+=buf.length;
    if(digest)hash.update(buf);
  }
  try{
    const stub=fs.readFileSync(path.join(__dirname,'Installer.bin'));
    if(stub.toString('ascii',0,2)!=='MZ')throw Error('Invalid installer launcher');
    fd=fs.openSync(temp,'wx');
    put(stub);
    for(const file of files){
      status('正在打包 '+file+'…');
      const start=position,name=Buffer.from('Navdata/'+file);
      const header=Buffer.alloc(30);
      header.writeUInt32LE(0x04034b50);
      header.writeUInt16LE(20,4);
      header.writeUInt16LE(8,6); // size and CRC in a trailing data descriptor
      header.writeUInt16LE(8,8); // DEFLATE
      header.writeUInt16LE(33,12);
      header.writeUInt16LE(name.length,26);
      put(header);put(name);
      const offset=position,source=path.join(dir,file);
      if(!fs.lstatSync(source).isFile())throw Error('Expected regular file: '+file);
      const input=fs.openSync(source,'r');
      let crc=0,total=0;
      try{
        const size=fs.fstatSync(input).size;
        if(!size||size>=0xffffffff)throw Error('Invalid size: '+file);
        while(total<size){
          const n=fs.readSync(input,block,0,Math.min(block.length,size-total),null);
          if(!n)throw Error('Unexpected EOF: '+file);
          total+=n;
          const chunk=block.subarray(0,n);
          crc=z.crc32(chunk,crc);
          // Each full flush ends at a byte boundary and resets the dictionary.
          put(z.deflateRawSync(chunk,{level:5,finishFlush:total<size?z.constants.Z_FULL_FLUSH:z.constants.Z_FINISH}));
        }
      }finally{fs.closeSync(input);}
      const descriptor=Buffer.alloc(16);
      descriptor.writeUInt32LE(0x08074b50);
      descriptor.writeUInt32LE(crc,4);
      descriptor.writeUInt32LE(position-offset,8);
      descriptor.writeUInt32LE(total,12);
      put(descriptor);
      const central=Buffer.alloc(46);
      central.writeUInt32LE(0x02014b50);
      central.writeUInt16LE(20,4);
      header.copy(central,6,4,14);
      descriptor.copy(central,16,4);
      central.writeUInt16LE(name.length,28);
      central.writeUInt32LE(start,42);
      entries.push(Buffer.concat([central,name]));
    }
    const start=position;
    for(const entry of entries)put(entry);
    const footer=Buffer.alloc(22),prefix=Buffer.from('FSINAV01|'+cycle+'|'+period+'|','ascii');
    footer.writeUInt32LE(0x06054b50);
    footer.writeUInt16LE(entries.length,8);footer.writeUInt16LE(entries.length,10);
    footer.writeUInt32LE(position-start,12);
    footer.writeUInt32LE(start,16);
    footer.writeUInt16LE(prefix.length+64,20);
    put(footer);put(prefix);put(Buffer.from(hash.digest('hex'),'ascii'),false);
    if(!process.permission)fs.fsyncSync(fd);
    fs.closeSync(fd);fd=undefined;
    fs.renameSync(temp,dest);
    return dest;
  }catch(error){
    if(fd!==undefined)try{fs.closeSync(fd);}catch{}
    try{fs.unlinkSync(temp);}catch{}
    throw error;
  }
}
module.exports={pack};
