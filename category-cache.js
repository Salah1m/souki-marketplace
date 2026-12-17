(function(){
  "use strict";
  const PREFIX="souki-category-cache-v1:";
  window.SoukiCategoryCache={
    read:function(key){
      try{
        const raw=localStorage.getItem(PREFIX+key);
        if(!raw)return null;
        const saved=JSON.parse(raw);
        return saved&&saved.version===1&&Array.isArray(saved.rows)?saved.rows:null;
      }catch(_){return null;}
    },
    readHome:function(categories){
      try{
        const raw=localStorage.getItem("souki-listings-cache-v2");
        if(!raw)return null;
        const rows=JSON.parse(raw);
        if(!Array.isArray(rows))return null;
        const allowed=new Set(categories);
        const matches=rows.filter(row=>allowed.has(String(row.category||"")));
        return matches.length?matches:null;
      }catch(_){return null;}
    },
    write:function(key,rows){
      try{
        if(!Array.isArray(rows))return;
        localStorage.setItem(PREFIX+key,JSON.stringify({version:1,savedAt:Date.now(),rows:rows.slice(0,100)}));
      }catch(error){console.warn("SOUKI category cache:",error);}
    }
  };
})();