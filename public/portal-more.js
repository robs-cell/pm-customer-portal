/* Paint Masters Customer Portal: Cabinets, Painter's Ally, Classes. Loaded by the portal page after sign-in. */
const TKH={'3251':'Hardener Fast 3251','3254':'Hardener Medium Fast 3254','3250':'Hardener Medium 3250','3252':'Hardener Slow 3252','3257':'Hardener Extra Slow 3257',
 '3220':'VHS Hardener Express 3220','3230':'VHS Hardener Medium 3230','3240':'VHS Hardener Slow 3240','3245':'VHS Hardener Extra Slow 3245',
 '15080':'Standox 2K Hardener 05-15','15013':'Standox 2K Hardener 15-25','15978':'Standox 2K Hardener 20-30','15935':'Standox 2K Hardener 25-40','16147':'Standox 2K Hardener 30-45',
 '483-76':'SelectClear Activator Fast 483-76','483-78':'SelectClear Activator Medium 483-78','483-79':'SelectClear Activator Slow 483-79','483-87':'Urethane Activator 483-87','483-88':'Hi Temp Activator 483-88',
 '258-07':'Low-Temp Activator 258-07','258-08':'Mid-Temp Activator 258-08','258-09':'High-Temp Activator 258-09','483-70':'Mid Temp Activator 483-70','483-71':'High Temp Activator 483-71'};
const TKRH=['Under 40% · Dry','40–60% · Moderate','60–80% · Humid','Over 80% · Very humid'];
const TKA='https://www.axalta.com/content/dam/NA/HQ/Public/';
const TK_KINDS=['Clear','Primer','Sealer','Surfacer','Adhesion','Other'];
const TK_BRANDS=['Spies Hecker','Nason','Standox','Axalta','Cromax','Paint Masters','Other'];

const fms=(f,m,s,rf,rm,rs)=>[{to:70,h:f,r:rf||''},{to:85,h:m,r:rm||''},{to:999,h:s||m,r:rs||rm||''}];
const VHS=[{to:68,h:'3220'},{to:77,h:'3230'},{to:85,h:'3240'},{to:999,h:'3245'}];
const STXB=[{to:59,h:'15080'},{to:68,h:'15013'},{to:77,h:'15978'},{to:86,h:'15935'},{to:999,h:'16147'}];
const PLN='Paint Masters sheet lists fast / medium / slow only. Temperatures use the common rule: fast under 70°F, medium 70–85°F, slow over 85°F.';
const PLX=['Optional: 1 oz PM 00 accelerator per ready-to-spray quart cuts buff time','Urethane retarder can slow the flash if needed'];
const TKD={
 '8820':{name:'8820 HS Speed Clear',short:'8820',brand:'Spies Hecker',kind:'Clear',mode:'grid',ok:true,tds:TKA+'SpiesHecker/Documents/tds-eng/SH-TDS-HS-Speed-Clearcoat-8820-Eng.pdf',
   grid:[['3251','3254','3250','3252'],['3254','3250','3252','3257'],['3250','3252','3257','3257']],
   extra:(T,R)=>[`Flash between coats: ${R>50?'1–2 minutes (humidity over 50%)':'3–4 minutes (humidity under 50%)'}`,'Mix 2:1 · pot life 45–60 min at 68°F','1 medium coat then 1 full coat with no flash, or 2 coats with the flash above','Air dry at 68°F: dust free 10–18 min · assembly / polish 2–4 h · deliver 8 h','Low bake: flash 3–5 min, 10–12 min at 110–120°F metal temp','Gun: HVLP 1.2–1.3 mm at 7–9 psi cap'],
   note:'From the Speed-TEC Activator Chart (July 2026). A slower hardener is OK when high humidity risks defects. A faster one is OK if it is drying too slowly or the air is dry.'},
 '5560S':{name:'5560 HS Speed Surfacer as sealer',short:'5560 Sealer',brand:'Spies Hecker',kind:'Sealer',mode:'grid',ok:true,tds:TKA+'SpiesHecker/Documents/tds-eng/SH-TDS-HS-Speed-Surfacer-5560-Eng.pdf',
   grid:[['3251','3254','3250','3252'],['3254','3250','3252','3252'],['3250','3250','3252','3252']],
   red:[['9065 or 3380','9065 or 3380','3380','3380'],['3380','3380','3380','3380'],['3380','3380','3380','3385']],
   extra:()=>['1 coat preferred (1, 1.5 or 2 coats)','Topcoat with Hi-TEC from 5 min up to 4 h (heat and humidity can shorten that). After 4 h scuff sand.','Under 293/295 solvent basecoat: flash 20 min first','Gun: HVLP 1.3–1.4 mm at 7–8 psi cap'],
   note:'Use 9065 or 3380, never both. A slower reducer helps on larger surfaces; 3385 slow for very large surfaces in high heat and humidity.'},
 '5560F':{name:'5560 HS Speed Surfacer (sanding)',short:'5560 Surfacer',brand:'Spies Hecker',kind:'Surfacer',mode:'grid',two:true,ok:true,tds:TKA+'SpiesHecker/Documents/tds-eng/SH-TDS-HS-Speed-Surfacer-5560-Eng.pdf',
   grid:[['3251','3254'],['3254','3254']],red:[['9065','3380'],['3380','3380']],
   extra:()=>['Mix 2:1 with 3251 / 3254 + 30–40% reducer · pot life 30–45 min','2–4 coats. First coat flash 2 min at 68°F, never over 5 min; no flash after that','Dry: 68°F 30–75 min · 104–113°F 10–20 min · 140–149°F 5–15 min','Gun: HVLP 1.6–1.8 mm at 7–8 psi cap'],
   note:'Humidity only matters below or above 40% for the surfacer.'},
 '8600':{name:'8600 HS Optimum Clear',short:'8600',brand:'Spies Hecker',kind:'Clear',mode:'temp',job:true,bands:VHS,tds:TKA+'SpiesHecker/Documents/tds-eng/SH-TDS-8600-Eng.pdf',
   lines:['Mix 3:1 with VHS 3220 / 3230 / 3240 / 3245 (or 3251 / 3254 / 3250 / 3252 / 3257) + 0–5% 8580 / 3363 / 3365','Pot life 1.5–2 h at 68°F','1 medium coat then 1 full coat, no flash · 2.0–2.5 mil','Dust free 40–50 min at 68°F · assemble 4–6 h · bake 15–30 min at 140°F metal temp'],
   note:'From the Permasolid VHS hardener chart: slow / extra slow for large jobs and over 77°F, medium at 68–77°F, express for spot repairs. Below 68°F is not on the part of the chart we have.'},
 '8180':{name:'8180 Permacron MS Clear',short:'8180',brand:'Spies Hecker',kind:'Clear',mode:'temp',job:true,bands:VHS,tds:TKA+'SpiesHecker/Documents/tds-eng/SH-TDS-8180-Eng.pdf',
   lines:['Mix 3:1 with VHS 3220–3245 + 10% 8580 / 3363 / 3365 (or 2:1 with HS 3307–3325)','Pot life 1.5–2 h at 68°F','1 medium coat then 1 full coat, no flash','Dust free 30 min at 68°F · bake 20–30 min at 130°F metal temp'],note:'Same VHS hardener chart as 8600.'},
 '8046':{name:'8046 Permacron MS Express Clear',short:'8046',brand:'Spies Hecker',kind:'Clear',mode:'temp',job:true,bands:VHS,tds:TKA+'SpiesHecker/Documents/tds-eng/SH-TDS-8046-Eng.pdf',
   lines:['Mix 3:1 with VHS 3220–3245 + 10% reducer (or 2:1 with HS 3307–3325 + 0–5%)','Pot life 1–1.5 h at 68°F','1 medium coat then 1 full coat, no flash','Dust free 15–20 min at 68°F · 10 min at 130°F metal temp'],note:'Same VHS hardener chart as 8600.'},
 '8094':{name:'8094 Permasolid Air Dry Clear',short:'8094',brand:'Spies Hecker',kind:'Clear',mode:'temp',job:true,bands:VHS,tds:TKA+'SpiesHecker/Documents/tds-eng/SH-TDS-8094NR-Eng.pdf',
   lines:['Mix 4:1 with VHS 3220–3245 + 30% 8580 / 3363 / 3365 / 9025','Pot life 1 h at 68°F','1.5 coats no flash, or 2 coats with 1–2 min flash','Dust free 15–20 min at 68°F · assemble 2.5–3 h','Flexible parts: 10% elastic additive 9050 before hardener'],note:'Same VHS hardener chart as 8600.'},
 '8035':{name:'8035 Permasolid HS Clear',short:'8035',brand:'Spies Hecker',kind:'Clear',mode:'speed',tds:TKA+'SpiesHecker/Documents/tds-eng/SH-TDS-8035-Eng.pdf',
   lines:['Pot life 1 h at 68°F','1 medium coat then 1 full coat, no flash','Dust free 30–40 min at 68°F · bake 20–30 min at 140°F'],note:'Axalta lists the mix as "see TDS". Open the TDS to confirm the hardener.'},
 '5310':{name:'5310 Permasolid HS Premium Surfacer',short:'5310',brand:'Spies Hecker',kind:'Surfacer',mode:'temp',bands:VHS,tds:TKA+'SpiesHecker/Documents/tds-eng/SH-TDS-5310-Eng.pdf',
   lines:['Mix 7:1 with VHS 3220–3245 + 10–20% reducer (or 4:1 with HS 3307–3325 + 0–10%)','Pot life 1.5–2 h at 68°F','2–4 coats','3.0–4.8 mil: 3–4 h at 68°F or 30 min at 140°F']},
 '5650':{name:'5650 Permahyd 2K Sealer',short:'5650',brand:'Spies Hecker',kind:'Sealer',mode:'one',bands:[{to:999,h:'3080',n:'Hi-TEC Hardener 3080'}],ok:true,tds:TKA+'SpiesHecker/Documents/tds-eng/SH-TDS-5650-Eng.pdf',
   lines:['Mix 1:1 with 3080 + 5%','Pot life 50 min at 70°F','1 medium coat · topcoat after 3–5 min flash'],note:'Waterborne sealer: one hardener for all temperatures.'},
 '5450':{name:'5450 Permasolid Spectro Sealer',short:'5450',brand:'Spies Hecker',kind:'Sealer',mode:'speed',tds:TKA+'SpiesHecker/Documents/tds-eng/SH-TDS-5450NR-Eng.pdf',lines:['Pot life 1 h at 68°F','Dry 20 min at 68°F'],note:'Axalta lists the mix as "see TDS".'},
 '258-00':{name:'Nason 258-00 Multi-Purpose Clear',short:'258-00',brand:'Nason',kind:'Clear',mode:'temp',bands:fms('258-07','258-08','258-09'),lines:[],note:'Not in Axalta\'s public catalog. Picks use the activator names (low / mid / high temp) and the common rule. Add the TDS when you have it.'},
 '496-00':{name:'Nason SelectClear 496-00 Spot Clear',short:'496-00',brand:'Nason',kind:'Clear',mode:'temp',bands:fms('483-76','483-78','483-79'),tds:TKA+'Nason/Documents/TDS/NSN-TDS-496-00-Eng.pdf',lines:['Mix 4:1 with 483-78 / 483-79','Pot life 2 h at 70°F','2 medium-wet coats, flash 3–5 min','Dust free 5–10 min at 70°F · 30 min at 140°F']},
 '497-00':{name:'Nason SelectClear 497-00 Multi-Panel Clear',short:'497-00',brand:'Nason',kind:'Clear',mode:'temp',bands:fms('483-76','483-78','483-79'),tds:TKA+'Nason/Documents/TDS/NSN-TDS-497-00-Eng.pdf',lines:['Mix 3:1 with 483-78 / 483-79','Pot life 3 h at 70°F','2 medium-wet coats, flash 5–7 min','Dust free 15–30 min at 70°F · 30 min at 140°F']},
 '498-00':{name:'Nason SelectClear 498-00 Multi-Panel Clear',short:'498-00',brand:'Nason',kind:'Clear',mode:'temp',bands:fms('483-76','483-78','483-79'),tds:TKA+'Nason/Documents/TDS/NSN-TDS-498-00-Eng.pdf',lines:['Mix 4:1 with 483-78 / 483-79','Pot life 3 h at 70°F','2 medium-wet coats, flash 5–7 min','Dust free 15–30 min at 70°F · 30 min at 140°F']},
 '465-00':{name:'Nason SelectClear 465-00 HS Clear',short:'465-00',brand:'Nason',kind:'Clear',mode:'temp',bands:[{to:85,h:'483-84',r:'441-21'},{to:999,h:'483-85',r:'441-22'}],tds:TKA+'Nason/Documents/TDS/NSN-TDS-465-00-Eng.pdf',lines:['Mix 2:1 with 483-84 / 483-85 + 20% 441-20 / 441-21 / 441-22','Pot life 2 h at 70°F','2 medium-wet coats, flash 5–7 min. No third coat.','Dust free 30 min at 70°F · 30 min at 140°F'],note:'Which of 483-84 / 483-85 is the slower one is not confirmed yet. Reducer 441-20 fast under 70°F.'},
 '475-00':{name:'Nason SelectClear 475-00 High Image Clear',short:'475-00',brand:'Nason',kind:'Clear',mode:'temp',bands:[{to:85,h:'483-70'},{to:999,h:'483-71'}],tds:TKA+'Nason/Documents/TDS/NSN-TDS-475-00-Eng.pdf',lines:['Mix 2:1 with 483-70 / 483-71','Pot life 3 h at 70°F','2 medium-wet coats, flash 5–10 min'],note:'483-71 as the high-temp activator is not confirmed yet.'},
 '421-19':{name:'Nason SelectPrime 421-17 / 421-19 2K Primer',short:'421-17/19',brand:'Nason',kind:'Primer',mode:'one',ok:true,bands:[{to:999,h:'483-87'}],tds:TKA+'Nason/Documents/TDS/NSN-TDS-421-17-421-19-Eng.pdf',lines:['Mix 4:1 with 483-87','Pot life 1 h at 70°F','2–4 medium-wet coats, flash 5–10 min','Air dry 2 h at 70°F · 30 min at 140°F']},
 '421-23':{name:'Nason SelectPrime 421-23 1K Primer-Surfacer',short:'421-23',brand:'Nason',kind:'Primer',mode:'one',ok:true,bands:[{to:999,h:'441-62',n:'Reducer 441-62'}],tds:TKA+'Nason/Documents/TDS/NSN-TDS-421-23-Eng.pdf',lines:['Mix 1:1 with 441-62','2 or more wet coats, flash 5–10 min','Sand 15–20 min · topcoat 20–30 min at 70°F']},
 '422-5X':{name:'Nason SelectSeal 422-50 / 51 / 52 2K Sealer',short:'422-5X',brand:'Nason',kind:'Sealer',mode:'temp',bands:[{to:85,h:'483-87'},{to:999,h:'483-88'}],tds:TKA+'Nason/Documents/TDS/NSN-TDS-422-5X-Eng.pdf',lines:['Mix 4:1 with 483-87 / 483-88','Pot life 1 h at 70°F','1 full coat to hiding, avoid heavy coats','Topcoat after 15 min flash']},
 '422-23':{name:'Nason SelectSeal 422-23 1K Sealer',short:'422-23',brand:'Nason',kind:'Sealer',mode:'one',ok:true,bands:[{to:999,h:'Ready to spray'}],tds:TKA+'Nason/Documents/TDS/NSN-TDS-422-23-Eng.pdf',lines:['Ready to spray','1 full coat or to hiding']},
 '491-10':{name:'Nason Ful-Poxy 491-10 / 491-12 Epoxy Primer-Sealer',short:'491-10/12',brand:'Nason',kind:'Primer',mode:'temp',bands:[{to:85,h:'483-01',n:'Epoxy Mid Temp Activator 483-01'},{to:999,h:'483-02'}],tds:TKA+'Nason/Documents/TDS/NSN-TDS-491-10-Eng.pdf',lines:['Mix 2:1 with 483-01 / 483-02','Pot life 12 h at 70°F','1 medium-wet coat (2 for max corrosion resistance)','Topcoat 30–60 min at 70°F'],note:'483-02 as the hot-weather activator is not confirmed yet.'},
 '491-16':{name:'Nason Ful-Poxy 491-16 Epoxy Primer-Sealer',short:'491-16',brand:'Nason',kind:'Primer',mode:'one',ok:true,bands:[{to:999,h:'483-19',n:'Ful-Poxy Activator 483-19'}],tds:TKA+'Nason/Documents/TDS/NSN-TDS-491-16-Eng.pdf',lines:['Mix 1:1 with 483-19','Pot life 24 h at 70°F','Topcoat after 1 h at 70°F · sand overnight']},
 '16252':{name:'Standox 2K Premium Clear',short:'Std Premium',brand:'Standox',kind:'Clear',mode:'temp',bands:STXB,tds:TKA+'Standox/Documents/tds-eng/SX-TDS-582-Eng.pdf',lines:['Mix 2:1 with Standox 2K Hardener + 0–5% thinner','Pot life 60–90 min at 68°F','1.5 coats, flash 5–10 min','Bake 30 min at 140°F'],note:'Standox hardeners are named by their °C range (15-25 = 59–77°F, 20-30 = 68–86°F, 25-40 = 77–104°F, 30-45 = 86–113°F).'},
 '16198':{name:'Standox 2K Clear 15-60 Plus',short:'Std 15-60',brand:'Standox',kind:'Clear',mode:'temp',bands:STXB,tds:TKA+'Standox/Documents/tds-eng/SX-TDS-9560-Eng.pdf',lines:['Mix 2:1 with Standox 2K Hardener + 0–5% thinner','Pot life 60–90 min at 68°F','1.5–2 coats in one go, flash 0–5 min before bake','Bake 15–20 min at 140°F'],note:'Standox hardeners are named by their °C range.'},
 '15161':{name:'Standox 2K HS System Filler',short:'Std Filler',brand:'Standox',kind:'Surfacer',mode:'temp',bands:STXB,tds:TKA+'Standox/Documents/tds-eng/SX-TDS-548-Eng.pdf',lines:['Mix 4:1 with Standox 2K Hardener + 0–10% thinner','Pot life 60–90 min at 68°F','2–3 coats up to 8 mil','30 min at 140°F panel temp']},
 '330':{name:'Axalta Plastic Primer Surfacer 320 / 330',short:'AX 320/330',brand:'Axalta',kind:'Primer',mode:'one',ok:true,bands:[{to:999,h:'331',n:'Plastic Primer Surfacer Hardener 331'}],tds:TKA+'Axalta/Documents/tds/AX-TDS-320-330-Eng.pdf',lines:['Mix 1:1 with 331','Pot life about 8 h at 68°F','1.5 coats (tack coat then full coat)']},
 '420':{name:'Axalta Etch Primer 420',short:'AX 420',brand:'Axalta',kind:'Primer',mode:'one',ok:true,bands:[{to:999,h:'421',n:'Etch Primer Activator 421'}],tds:TKA+'Axalta/Documents/tds/AX-TDS-420-Eng.pdf',lines:['Mix 1:1 with 421','Pot life about 8 h at 68°F','1 medium + 1 full coat, or 2 coats with 5 min flash','Dry 30 min at 68°F']},
 'VS3000':{name:'Axalta VS3000 Etch Primer',short:'VS3000',brand:'Axalta',kind:'Primer',mode:'one',ok:true,bands:[{to:999,h:'VS3001',n:'Activator/Reducer VS3001'}],tds:TKA+'Axalta/Documents/tds/VAB_TDS_VS3000_Etch_Primer_EN.pdf',lines:['Mix 2:1 with VS3001','Pot life 8 h at 70°F','1 medium-wet coat · tack 20–30 min before primer or sealer']},
 '300':{name:'Axalta Adhesion Promoter 300 / 305 / 310A',short:'AX 300',brand:'Axalta',kind:'Adhesion',mode:'one',ok:true,bands:[{to:999,h:'Ready to spray'}],tds:TKA+'Axalta/Documents/tds/AX-TDS-300-Eng.pdf',lines:['Ready to spray','1.5 coats','Dry about 15 min at 68°F']},
 'PM2000':{name:'Paint Masters 2000 Performance Clear',short:'PM 2000',brand:'Paint Masters',kind:'Clear',mode:'temp',bands:fms('2010','2020','2020'),lines:['Mix 4:1 with 2010 fast / 2020 medium','Pot life 3 h at 72°F','2–3 wet coats at 50–60 psi, flash 5–12 min','Buff 6–8 h at 72°F · bake 30 min at 140°F',...PLX],note:PLN+' There is no slow activator for 2000, so use 2020 when it is hot.'},
 'PM3000':{name:'Paint Masters 3000 Premium HS Clear',short:'PM 3000',brand:'Paint Masters',kind:'Clear',mode:'temp',bands:fms('3010','3020','3030'),lines:['Mix 2:1 with 3010 / 3020 / 3030','Pot life 3 h at 72°F','2 wet coats at 50–60 psi, flash 10 min','Buff 12 h at 72°F · bake 30 min at 140°F','Sheet says it works very well in hot, humid shops',...PLX],note:PLN},
 'PM3100':{name:'Paint Masters 3100 MS Spot Panel Clear',short:'PM 3100',brand:'Paint Masters',kind:'Clear',mode:'temp',bands:fms('3010','3020','3030'),lines:['Mix 4:1 with 3010 / 3020 / 3030','Pot life 3 h at 72°F','2–3 wet coats at 45–55 psi, flash 10 min','Buff 8 h at 72°F · bake 40 min at 140°F',...PLX],note:PLN},
 'PM3200':{name:'Paint Masters 3200 MS Multi Panel Clear',short:'PM 3200',brand:'Paint Masters',kind:'Clear',mode:'temp',bands:fms('3010','3020','3030'),lines:['Mix 4:1 with 3010 / 3020 / 3030','Pot life 3 h at 72°F','2 full wet coats at 50–65 psi, flash 15–20 min','Buff 10–12 h at 72°F · bake 40 min at 140°F',...PLX],note:PLN},
 'PM4000':{name:'Paint Masters 4000 Premium HS Euro Clear',short:'PM 4000',brand:'Paint Masters',kind:'Clear',mode:'temp',bands:fms('4010','4020','4030'),lines:['Mix 2:1 with 4010 / 4020 / 4030 (up to 10% reducer)','Pot life 5 h at 70°F','2 wet coats at 45–50 psi, flash 5–10 min','Buff 6–8 h at 72°F · bake 15–20 min at 140°F',...PLX],note:PLN},
 'PM4200':{name:'Paint Masters 4200 Performance Clear',short:'PM 4200',brand:'Paint Masters',kind:'Clear',mode:'temp',bands:fms('4210','4220','4230'),lines:['Mix 2:1 with 4210 / 4220 / 4230','Pot life 1 h at 70°F','2 wet coats at 35–45 psi, flash 5–10 min','Buff 6–8 h at 72°F · bake 30 min at 140°F',...PLX],note:PLN},
 'PM5000':{name:'Paint Masters 5000 MS Euro Clear',short:'PM 5000',brand:'Paint Masters',kind:'Clear',mode:'temp',bands:fms('5010','5020','5030'),lines:['Mix 2:1 with 5010 / 5020 / 5030','Pot life 2 h at 77°F','2–3 wet coats at 35–50 psi, flash 10–15 min','Buff 12–24 h at 72°F · bake 35 min at 140°F',...PLX],note:PLN},
 'PMHS21':{name:'Paint Masters HS21 Premium High Gloss Clear',short:'PM HS21',brand:'Paint Masters',kind:'Clear',mode:'temp',bands:fms('HS21F','HS21M','HS21S'),lines:['Mix 2:1 with HS21F / HS21M / HS21S (up to 10% reducer)','Pot life 2–4 h at 70°F','2 wet coats at 29–40 psi, flash 5–10 min','Buff 12 h at 70°F · bake 30 min at 140°F',...PLX],note:PLN},
 'PM9000':{name:'Paint Masters 9000 Quick Cure Clear',short:'PM 9000',brand:'Paint Masters',kind:'Clear',mode:'one',ok:true,bands:[{to:999,h:'9010',n:'Quick Cure Activator 9010'}],lines:['Mix 4:1 with 9010','Pot life 30–45 min at 72°F','Spot and one-panel only: 3 light coats back to back at 10 psi, no flash','Buff 20–25 min at 72°F · bake 5 min at 130°F']},
 'PMP41':{name:'Paint Masters P41 2K Primer / Surfacer / Sealer',short:'PM P41',brand:'Paint Masters',kind:'Primer',mode:'temp',bands:fms('P41H','P41H','P41H','R65','R75','R85'),lines:['High build 4:1 + 5–10% reducer · medium build 4:1 + 15–20% · sealer 4:1:1','2–3 coats at 35–45 psi, 1.6–1.8 tip, flash 15 min','Topcoat within 24 h of sanding'],note:'P41H is the only activator. Reducer by temperature (R65 / R75 / R85) uses the common rule and is not on the sheet.'},
 'PMP12':{name:'Paint Masters P12 1K Primer / Sealer',short:'PM P12',brand:'Paint Masters',kind:'Primer',mode:'one',ok:true,bands:[{to:999,h:'Ready to spray'}],lines:['Ready to spray, no reduction','1 uniform coat, 15 min before topcoat','Do not leave on the mixing machine']},
 'ANY':{name:'Any other clear (speed guide)',short:'Other',brand:'Other',kind:'Clear',mode:'speed',ok:true,lines:[],note:'Not in the list yet. This gives the speed to reach for using the common rule. Check the TDS for the exact hardener.'}};
const TKSP=['Fast','Medium','Slow'];
const tkTB=T=>T<68?-1:T<75?0:T<85?1:T<=100?2:3;
const tkRB=(R,two)=>two?(R<40?0:1):(R<40?0:R<60?1:R<80?2:3);
const tkSpeed=T=>T<70?0:T<85?1:2;
const tkHN=(b)=>b&&(b.n||TKH[b.h]||b.h)||'';

function tkPick(prod,T,R,job){const P=typeof prod==='string'?tkP(prod):prod;if(!P||T==null||isNaN(T))return null;
  if(P.mode==='grid'){if(R==null||isNaN(R))return null;const tb=tkTB(T);const out={tb,rb:tkRB(R,P.two),cls:'h'};
    if(tb<0){out.warn='Below 68°F: the chart starts at 68°F. Warm the booth up first.';out.h=P.grid[0][out.rb];out.r=P.red&&P.red[0][out.rb]}
    else if(tb>2){out.warn='Above 100°F: past the chart. Use the slowest option and check the TDS.';out.h=P.grid[P.two?1:2][out.rb];out.r=P.red&&P.red[P.two?1:2][out.rb]}
    else{const row=P.two?Math.min(tb,1):tb;out.h=P.grid[row][out.rb];out.r=P.red&&P.red[row][out.rb]}out.n=TKH[out.h]||out.h;out.k=out.h;return out}
  if(P.mode==='speed'){let i=tkSpeed(T);if(job==='spot')i=Math.max(0,i-1);if(job==='overall')i=Math.min(2,i+1);return {h:TKSP[i],n:TKSP[i]+' hardener / activator',k:'sp'+[0,2,4][i],sp:i,warn:T<60?'Under 60°F: warm the booth and the car before spraying.':T>100?'Over 100°F: use the slowest hardener and check the TDS.':''}}
  const B=(P.bands||[]).filter(b=>b&&b.h);if(!B.length)return null;let i=B.findIndex(b=>T<(+b.to||999));if(i<0)i=B.length-1;
  if(P.job&&B.length>1){if(job==='spot')i=Math.max(0,i-1);if(job==='overall')i=Math.min(B.length-1,i+1)}
  const b=B[i];const lv=B.length>1?Math.round(i/(B.length-1)*4):2;
  const sw=B.length===3&&new Set(B.map(x=>x.h)).size===3&&!b.n&&!TKH[b.h]?['Fast','Medium','Slow'][i]+' activator '+b.h:'';
  return {h:b.h,n:sw||tkHN(b),r:b.r||'',k:P.mode==='one'?'sp2':'sp'+lv,band:i,warn:T<60?'Under 60°F: warm the booth and the car before spraying.':T>100?'Over 100°F: past every chart. Use the slowest option and check the TDS.':''}}
const tkC=f=>(f-32)*5/9,tkF=c=>c*9/5+32;
const tkRH=(Tf,Tdf)=>{const a=17.625,b=243.04,T=tkC(Tf),D=tkC(Tdf);return Math.max(1,Math.min(100,100*Math.exp(a*D/(b+D))/Math.exp(a*T/(b+T))))};
const tkDew=(Tf,R)=>{const a=17.625,b=243.04,T=tkC(Tf);const g=Math.log(R/100)+a*T/(b+T);return tkF(b*g/(a-g))};
const tkLines=(P,T,R)=>P.extra&&!P.edited?P.extra(T,R):(P.lines||[]);

/* ---------- shared ---------- */
var PA={data:null,busy:false,sub:'pick',prod:'8820',t:'',rh:'',job:'panel',wx:'',wxBusy:false,err:''},CB={data:null,busy:false,f:''},CLS={data:null,busy:false};
try{var _s=JSON.parse(localStorage.getItem('pa_set')||'{}');if(_s.prod)PA.prod=_s.prod;if(_s.job)PA.job=_s.job;if(_s.sub)PA.sub=_s.sub;if(_s.by)PA.by=_s.by;}catch(x){}
function paSave(){try{localStorage.setItem('pa_set',JSON.stringify({prod:PA.prod,job:PA.job,sub:PA.sub,by:PA.by||''}));}catch(x){}}
function getJ(u){return fetch(u,{cache:'no-store'}).then(function(r){if(r.status===401){location.href='/';return null;}return r.json();});}
function dShort(ms){if(!ms)return '';return new Date(ms).toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});}
function nq(n){return n==null||n===''?'':String(Math.round(n*100)/100);}

/* ---------- Cabinets ---------- */
function cbLoad(){if(CB.busy)return;CB.busy=true;getJ('/api/cabinets').then(function(j){CB.busy=false;if(j){CB.data=j;if(TAB==='cab')draw();}}).catch(function(){CB.busy=false;});}
function cbLow(b){return b.oh!=null&&b.par!=null&&b.oh<b.par;}
function vCabs(){if(!CB.data){cbLoad();return '<div class="card mut">Loading your cabinets...</div>';}
  var C=CB.data.cabs||[];if(!C.length)return '<div class="card mut">No Paint Masters cabinets are linked to this login yet. Call your Paint Masters store.</div>';
  var all=[];C.forEach(function(c){c.bins.forEach(function(b){all.push(b);});});
  var low=all.filter(cbLow).length,on=all.filter(function(b){return b.on>0;}).length;
  var h='<div class="kpis"><div class="kpi"><span class="lbl">Cabinets</span><b>'+C.length+'</b></div><div class="kpi"><span class="lbl">Items stocked</span><b>'+all.length+'</b></div><div class="kpi'+(low?' low':'')+'"><span class="lbl">Below par at last count</span><b>'+low+'</b></div><div class="kpi"><span class="lbl">On order now</span><b>'+on+'</b></div></div>';
  h+='<div class="card"><div class="row"><div><b style="font-size:19px">Your Paint Masters cabinets</b><div class="mut">Paint Masters counts and refills these for you. Par is the full amount each spot should hold.'+(CB.data.lastOrder?' Last refill order: '+dShort(CB.data.lastOrder)+'.':'')+' Need something sooner? Call your store.</div></div><span class="sp"></span><input id="cbf" placeholder="Find a part or item" value="'+e(CB.f)+'" oninput="CB.f=this.value;cbRows()" style="min-width:220px"><button class="btn sm line" onclick="CB.data=null;draw()">Refresh</button></div></div><div id="cbrows"></div>';
  return h;}
function cbRows(){var el=document.getElementById('cbrows');if(!el||!CB.data)return;var f=(CB.f||'').toLowerCase(),h='';
  (CB.data.cabs||[]).forEach(function(c){var B=c.bins.filter(function(b){return !f||(b.code+' '+b.item+' '+b.bin).toLowerCase().indexOf(f)>=0;});if(f&&!B.length)return;
    var lo=c.bins.filter(cbLow).length;
    h+='<div class="card" style="padding:0;overflow:hidden"><div class="row" style="padding:16px 20px"><div><b style="font-size:19px">'+e(c.name||c.code)+'</b><div class="mut">'+e(c.code)+(c.type?' &middot; '+e(c.type):'')+' &middot; '+c.bins.length+' item'+(c.bins.length===1?'':'s')+' &middot; '+(c.counted?'last counted '+dShort(c.counted):'not counted yet')+'</div></div><span class="sp"></span>'+(lo?'<span class="chip low">'+lo+' below par</span>':(c.counted?'<span class="chip ok">Stocked</span>':''))+'</div>';
    h+='<div style="overflow-x:auto"><table><tr><th>Spot</th><th>Part #</th><th>Item</th><th>Unit</th><th class="r">Par</th><th class="r">Last count</th><th class="r">On order</th><th></th></tr>'+B.map(function(b){return '<tr><td class="mut" style="white-space:nowrap">'+e(b.bin)+'</td><td class="code">'+e(b.code)+'</td><td>'+e(b.item)+'</td><td class="mut">'+e(b.unit)+'</td><td class="r">'+nq(b.par)+'</td><td class="r"><b>'+nq(b.oh)+'</b></td><td class="r">'+(b.on?'<b>'+nq(b.on)+'</b>':'')+'</td><td>'+(b.on?'<span class="chip">On order</span>':cbLow(b)?'<span class="chip low">Below par</span>':b.oh==null?'<span class="chip unk">Not counted</span>':'<span class="chip ok">OK</span>')+'</td></tr>';}).join('')+'</table></div></div>';});
  el.innerHTML=h||'<div class="card mut">Nothing matches.</div>';}

/* ---------- Classes ---------- */
function vClasses(){if(!CLS.data){if(!CLS.busy){CLS.busy=true;getJ('/api/classes').then(function(j){CLS.busy=false;if(j){CLS.data=j;if(TAB==='cls')draw();}}).catch(function(){CLS.busy=false;});}return '<div class="card mut">Loading...</div>';}
  var L=CLS.data.links||[];
  return '<div class="card"><b style="font-size:19px">Training and classes</b><div class="mut">Classes from the brands on your shelf. Each link opens the maker\'s own training page. Want help picking a class or getting signed up? Ask your Paint Masters rep.</div></div>'+
    '<div class="clsgrid">'+L.map(function(l){return '<a class="card cls" href="'+e(l.url)+'" target="_blank" rel="noopener"><b>'+e(l.title)+'</b><span class="mut">'+e(l.note||'')+'</span><span class="go">Open &rsaquo;</span></a>';}).join('')+'</div>';}

/* ---------- Painter's Ally ---------- */
function tkAll(){var out={};Object.keys(TKD).forEach(function(k){out[k]=Object.assign({},TKD[k],{id:k});});
  var O=(PA.data&&PA.data.over)||{};Object.keys(O).forEach(function(k){var v=O[k];if(out[k]){var m=Object.assign({},out[k],v,{id:k,edited:true});if(v.lines||v.bands)delete m.extra;if(v.bands&&out[k].mode==='grid'&&!v.mode)m.mode='temp';out[k]=m;}else out[k]=Object.assign({},v,{id:k});});
  Object.keys(out).forEach(function(k){if(out[k].hide||!out[k].name)delete out[k];});return out;}
function tkP(id){var A=tkAll();return A[id]||A['8820']||A[Object.keys(A)[0]];}
function paLoad(){if(PA.busy)return;PA.busy=true;getJ('/api/pa').then(function(j){PA.busy=false;if(j){PA.data=j;if(TAB==='pa')draw();}}).catch(function(){PA.busy=false;});}
function paSub(s){PA.sub=s;paSave();draw();}
function vPA(){if(!PA.data){paLoad();return '<div class="card mut">Loading Painter\'s Ally...</div>';}
  var subs=[['pick','Hardener pick'],['timers','Timers'],['jobs','Jobs']];
  var h='<div class="row" style="margin:0 0 14px"><h2 style="margin:0;font-weight:900">Painter\'s Ally</h2><span class="sp"></span><div class="seg">'+subs.map(function(s){return '<button class="'+(PA.sub===s[0]?'on':'')+'" onclick="paSub(\''+s[0]+'\')">'+s[1]+'</button>';}).join('')+'</div></div>'+(MSG||'');MSG='';
  return h+(PA.sub==='timers'?paTimers():PA.sub==='jobs'?paJobs():paPick());}
function paProdSel(){var A=tkAll(),by={};Object.keys(A).forEach(function(k){var P=A[k];(by[P.brand||'Other']=by[P.brand||'Other']||[]).push(P);});
  var order=TK_BRANDS.filter(function(b){return by[b];}).concat(Object.keys(by).filter(function(b){return TK_BRANDS.indexOf(b)<0;}));
  return '<select id="pap" onchange="PA.prod=this.value;paSave();draw()" style="min-width:240px;max-width:100%;font-weight:900">'+order.map(function(b){return '<optgroup label="'+e(b)+'">'+by[b].sort(function(a,c){return a.name.localeCompare(c.name);}).map(function(P){return '<option value="'+e(P.id)+'"'+(P.id===tkP(PA.prod).id?' selected':'')+'>'+e(P.name)+'</option>';}).join('')+'</optgroup>';}).join('')+'</select>';}
function paPick(){var P=tkP(PA.prod),needR=P.mode==='grid',jobOn=P.job||P.mode==='speed';
  var h='<div class="card"><div class="row"><div><span class="lbl">Product</span><br>'+paProdSel()+'</div>'+
    '<div><span class="lbl">Booth temp &deg;F</span><br><input class="q" id="pat" inputmode="decimal" value="'+e(PA.t)+'" oninput="PA.t=this.value;paRes()" placeholder="72"></div>'+
    '<div><span class="lbl">Humidity %'+(needR?'':' (optional)')+'</span><br><input class="q" id="par" inputmode="decimal" value="'+e(PA.rh)+'" oninput="PA.rh=this.value;paRes()" placeholder="50"></div>'+
    (jobOn?'<div><span class="lbl">Job size</span><br><select id="paj" onchange="PA.job=this.value;paSave();paRes()">'+[['spot','Spot repair'],['panel','A panel or two'],['overall','Large job / overall']].map(function(j){return '<option value="'+j[0]+'"'+(PA.job===j[0]?' selected':'')+'>'+j[1]+'</option>';}).join('')+'</select></div>':'')+
    '<span class="sp"></span><button class="btn line" id="pawx" onclick="paWx()">'+(PA.wxBusy?'Checking...':'Use today\'s weather')+'</button></div>'+
    (PA.wx?'<div class="mut" style="margin-top:8px">'+e(PA.wx)+'</div>':'')+(PA.err?'<div class="msg warn">'+e(PA.err)+'</div>':'')+'</div><div id="pares"></div>'+
    '<p class="mut">A guide only. The product\'s data sheet always wins, and so does what the paint is doing in your booth. Questions? Call your Paint Masters tech.</p>';
  return h;}
function paRes(){var el=document.getElementById('pares');if(!el)return;var P=tkP(PA.prod),T=PA.t===''?null:parseFloat(PA.t),R=PA.rh===''?null:parseFloat(PA.rh);
  var tds=P.tds?'<a class="btn sm line" href="'+e(P.tds)+'" target="_blank" rel="noopener">Open the data sheet (TDS)</a>':'';
  if(T==null||isNaN(T)||(P.mode==='grid'&&(R==null||isNaN(R)))){el.innerHTML='<div class="card"><div class="row"><div><b style="font-size:19px">'+e(P.name)+'</b><div class="mut">Type the booth temperature'+(P.mode==='grid'?' and humidity':'')+' to get the pick.</div></div><span class="sp"></span>'+tds+'</div></div>';return;}
  var o=tkPick(P,T,R,PA.job);if(!o){el.innerHTML='<div class="card mut">No rule on file for this product yet. '+tds+'</div>';return;}
  var lines=[];try{lines=tkLines(P,T,R==null?50:R)||[];}catch(x){}
  var h='<div class="card pacard"><span class="lbl">'+e(P.name)+' at '+Math.round(T)+'&deg;F'+(R!=null&&!isNaN(R)?' &middot; '+Math.round(R)+'% humidity':'')+'</span><div class="row" style="margin-top:6px"><div><div class="big">'+e(o.n||o.h)+'</div>'+(o.r?'<div style="font-weight:900;margin-top:4px">Reducer: '+e(o.r)+'</div>':'')+'</div><span class="sp"></span>'+tds+'</div>'+
    (o.warn?'<div class="msg warn">'+e(o.warn)+'</div>':'')+(P.ok?'':'<div class="msg warn">This pick uses the common speed rule (fast under 70&deg;F, medium 70 to 85&deg;F, slow over 85&deg;F). Confirm it on the data sheet before you mix.</div>')+
    (lines.length?'<ul class="palines">'+lines.map(function(l){return '<li>'+e(l)+'</li>';}).join('')+'</ul>':'')+(P.ok&&P.note?'<div class="mut">'+e(P.note)+'</div>':'')+'</div>';
  el.innerHTML=h;}
function paWx(){var c=PA.data.loc;if(!c||PA.wxBusy)return;PA.wxBusy=true;PA.err='';var b=document.getElementById('pawx');if(b)b.textContent='Checking...';
  fetch('https://api.open-meteo.com/v1/forecast?latitude='+c[0]+'&longitude='+c[1]+'&current=temperature_2m,relative_humidity_2m&temperature_unit=fahrenheit&timezone=America%2FNew_York').then(function(r){if(!r.ok)throw new Error('x');return r.json();}).then(function(j){PA.wxBusy=false;var t=Math.round(j.current.temperature_2m),r=Math.round(j.current.relative_humidity_2m);PA.t=String(t);PA.rh=String(r);PA.wx='Outside air near '+PA.data.store+' right now: '+t+'°F, '+r+'% humidity. If your booth is heated, type the booth temperature instead.';draw();}).catch(function(){PA.wxBusy=false;PA.err='Weather is not reachable right now. Type the temperature and humidity.';draw();});}

/* timers: kept on this computer, so they survive a page reload */
var TM=[];try{TM=JSON.parse(localStorage.getItem('pa_timers')||'[]').filter(function(t){return t&&t.end>Date.now()-3600e3;});}catch(x){TM=[];}
function tmSave(){try{localStorage.setItem('pa_timers',JSON.stringify(TM));}catch(x){}}
function tmAdd(min,label){min=parseFloat(min);if(!(min>0)||min>1440){MSG='<div class="msg err">Type the minutes (1 to 1440).</div>';draw();return;}TM.push({id:Date.now()+''+Math.floor(Math.random()*1000),label:(label||'').trim().slice(0,40)||(min+' min timer'),end:Date.now()+min*60000,min:min});tmSave();paBeepUnlock();draw();}
function tmDel(id){TM=TM.filter(function(t){return t.id!==id;});tmSave();draw();}
function tmFmt(ms){if(ms<=0)return 'Done';var s=Math.ceil(ms/1000),h=Math.floor(s/3600),m=Math.floor(s%3600/60),x=s%60;return (h?h+':':'')+(h&&m<10?'0':'')+m+':'+(x<10?'0':'')+x;}
var _ac=null;function paBeepUnlock(){try{_ac=_ac||new (window.AudioContext||window.webkitAudioContext)();if(_ac.state==='suspended')_ac.resume();}catch(x){}}
function paBeep(){try{paBeepUnlock();[0,0.35,0.7].forEach(function(d){var o=_ac.createOscillator(),g=_ac.createGain();o.frequency.value=880;o.connect(g);g.connect(_ac.destination);g.gain.setValueAtTime(0.25,_ac.currentTime+d);g.gain.exponentialRampToValueAtTime(0.001,_ac.currentTime+d+0.3);o.start(_ac.currentTime+d);o.stop(_ac.currentTime+d+0.3);});}catch(x){}}
var _title=document.title;
setInterval(function(){var nowT=Date.now(),ring=false,anyDone=false;TM.forEach(function(t){var left=t.end-nowT;if(left<=0){anyDone=true;if(!t.rang){t.rang=1;ring=true;}}var el=document.querySelector('[data-tm="'+t.id+'"]');if(el){el.textContent=tmFmt(left);var c=el.closest('.tmr');if(c)c.className='tmr'+(left<=0?' done':'');}});
  if(ring){tmSave();paBeep();}document.title=anyDone?'TIMER DONE - '+_title:_title;
  if(TAB==='pa'&&PA.sub==='jobs')document.querySelectorAll('[data-run]').forEach(function(el){el.textContent=hrs(+el.getAttribute('data-base')+(Date.now()-+el.getAttribute('data-run')));});},1000);
function paTimers(){var pre=[['Flash',5],['Flash',10],['Flash',15],['Bake',20],['Bake',30],['Pot life',60]];
  var h='<div class="card"><span class="lbl">Start a timer</span><div class="row" style="margin-top:10px">'+pre.map(function(p){return '<button class="btn line" onclick="tmAdd('+p[1]+',\''+p[0]+' '+p[1]+' min\')">'+p[0]+' '+p[1]+'</button>';}).join('')+'</div>'+
    '<div class="row" style="margin-top:12px"><input id="tml" placeholder="What for? e.g. RO 4412 clear" style="min-width:240px"><input class="q" id="tmm" inputmode="decimal" placeholder="min"><button class="btn" onclick="tmAdd(document.getElementById(\'tmm\').value,document.getElementById(\'tml\').value)">Start</button></div>'+
    '<div class="mut" style="margin-top:8px">Timers beep when they finish and stay on this computer even if the page reloads. Keep this tab open to hear them.</div></div>';
  if(!TM.length)return h+'<div class="card mut">No timers running.</div>';
  return h+'<div class="tmgrid">'+TM.slice().sort(function(a,b){return a.end-b.end;}).map(function(t){var left=t.end-Date.now();return '<div class="tmr'+(left<=0?' done':'')+'"><span class="lbl">'+e(t.label)+'</span><b data-tm="'+t.id+'">'+tmFmt(left)+'</b><button class="btn sm line" onclick="tmDel(\''+t.id+'\')">'+(left<=0?'Clear':'Stop')+'</button></div>';}).join('')+'</div>';}

/* jobs by RO: saved for the whole shop */
function hrs(ms){var h=ms/3600000;return (Math.round(h*10)/10).toFixed(1)+' h';}
function jobPost(u,b){post(u,b).then(function(j){if(j.error){MSG='<div class="msg err">'+e(j.error)+'</div>';}else if(j.jobs)PA.data.jobs=j.jobs;draw();});}
function jobAdd(){var g=function(x){var el=document.getElementById(x);return el?el.value.trim():'';};PA.by=g('jp');paSave();jobPost('/api/pa/job',{ro:g('jr'),vehicle:g('jv'),color:g('jc'),painter:g('jp'),hours:g('jh'),note:g('jn')});}
function jobClock(id,on){jobPost('/api/pa/clock',{id:id,on:on,by:PA.by||''});}
function jobDone(id){jobPost('/api/pa/job',{id:id,status:'done',by:PA.by||''});}
function jobOpen(id){jobPost('/api/pa/job',{id:id,status:'open'});}
function jobDel(id){if(window.confirm&&!confirm('Delete this job and its hours?'))return;jobPost('/api/pa/job/delete',{id:id});}
function paJobs(){var J=PA.data.jobs||[],open=J.filter(function(j){return j.status==='open';}),done=J.filter(function(j){return j.status!=='open';});
  var h='<div class="card"><span class="lbl">Add a job</span><div class="row" style="margin-top:10px"><div><span class="lbl">RO #</span><br><input id="jr" size="10" style="font-weight:900"></div><div><span class="lbl">Vehicle</span><br><input id="jv" size="24" placeholder="2022 Camry, white"></div><div><span class="lbl">Color code</span><br><input id="jc" size="10" placeholder="040"></div><div><span class="lbl">Painter</span><br><input id="jp" size="14" value="'+e(PA.by||'')+'"></div><div><span class="lbl">Paint hours</span><br><input class="q" id="jh" inputmode="decimal" placeholder="4.5"></div><div><span class="lbl">Note</span><br><input id="jn" size="24" placeholder="Blend the left door"></div><span class="sp"></span><button class="btn" onclick="jobAdd()">Add job</button></div></div>';
  h+='<h2 style="margin:20px 0 12px;font-weight:900">Open jobs</h2>';
  if(!open.length)h+='<div class="card mut">No open jobs. Add one above when a car comes to paint.</div>';
  open.forEach(function(j){var run=j.run_since?new Date(j.run_since).getTime():0,w=j.worked+(run?Date.now()-run:0),over=j.hours!=null&&w/3600000>j.hours;
    h+='<div class="card job'+(run?' run':'')+'"><div class="row"><div style="min-width:0"><b style="font-size:20px">RO '+e(j.ro)+'</b> <span class="mut">'+e([j.vehicle,j.color?'color '+j.color:'',j.painter].filter(Boolean).join(' · '))+'</span>'+(j.note?'<div class="mut">'+e(j.note)+'</div>':'')+'</div><span class="sp"></span>'+
      '<div style="text-align:right"><div class="big'+(over?' over':'')+'"'+(run?' data-run="'+run+'" data-base="'+j.worked+'"':'')+'>'+hrs(w)+'</div><div class="mut">'+(j.hours!=null?'of '+j.hours+' paint hours':'worked')+(run?' &middot; clock running'+(j.run_by?' ('+e(j.run_by)+')':''):'')+'</div></div></div>'+
      '<div class="row" style="margin-top:12px">'+(run?'<button class="btn dark" onclick="jobClock('+j.id+',false)">Stop the clock</button>':'<button class="btn" onclick="jobClock('+j.id+',true)">Start the clock</button>')+'<button class="btn line" onclick="jobDone('+j.id+')">Finished</button><span class="sp"></span><button class="btn sm line" onclick="jobDel('+j.id+')">Delete</button></div></div>';});
  h+='<h2 style="margin:22px 0 12px;font-weight:900">Finished, last 30 days</h2>';
  if(!done.length)h+='<div class="card mut">Nothing finished yet.</div>';
  else h+='<div class="card" style="padding:0;overflow-x:auto"><table><tr><th>RO #</th><th>Vehicle</th><th>Color</th><th>Painter</th><th class="r">Worked</th><th class="r">Paint hours</th><th>Finished</th><th></th></tr>'+done.map(function(j){return '<tr><td class="code">'+e(j.ro)+'</td><td>'+e(j.vehicle)+'</td><td>'+e(j.color)+'</td><td>'+e(j.painter)+'</td><td class="r"><b>'+hrs(j.worked)+'</b></td><td class="r">'+(j.hours!=null?j.hours:'')+'</td><td class="mut">'+dShort(new Date(j.done_at).getTime())+'</td><td class="r"><button class="btn sm line" onclick="jobOpen('+j.id+')">Reopen</button></td></tr>';}).join('')+'</table></div>';
  return h;}
function moreAfter(t){if(t==='cab')cbRows();if(t==='pa'&&PA.sub==='pick')paRes();}
