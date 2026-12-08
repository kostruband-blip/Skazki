const crypto=require('node:crypto');
const models=require('../lib/models');
module.exports=async function handler(req,res){
 const token=process.env.ADMIN_TOKEN||'',header=req.headers.authorization||'',given=header.startsWith('Bearer ')?header.slice(7):'';
 const a=Buffer.from(token),b=Buffer.from(given);if(!token||a.length!==b.length||!crypto.timingSafeEqual(a,b))return res.status(404).json({error:'not found'});
 if(!process.env.GEMINI_API_KEY)return res.status(503).json({error:'config'});
 try{await models.load(process.env.GEMINI_API_KEY,Date.now()+15000)}catch{return res.status(503).json({error:'config'})}
 const s=models.state,pauses={};for(const [name,p] of s.cooldowns)if(p.until>Date.now())pauses[name]={until:new Date(p.until).toISOString(),reason:p.reason};
 return res.status(200).json({scope:'this function instance only; not global',loadedAt:s.loadedAt?new Date(s.loadedAt).toISOString():null,source:s.source,models:s.models.map(models.nameOf),rings:{text:s.rings.text.map(models.nameOf),image:s.rings.image.map(models.nameOf)},pointers:s.pointers,pauses});
};
