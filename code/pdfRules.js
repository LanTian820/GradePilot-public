const pdfRules = (() => {
  const clean = s => s.replace(/[０-９]/g,c=>String(c.charCodeAt(0)-65296))
    .replace(/（/g,"(").replace(/）/g,")").replace(/．/g,".").replace(/(?<![a-zA-Z])\s+|\s+(?![a-zA-Z])/g,"");
  function prepare(pages) {
    const lines = pages.flatMap(p=>p.text.split(/\r?\n/).map(raw=>{
      let t=clean(raw);
      if (!p.scan) return t;
      // Reviewable OCR normalization, never applied to edits made by the reviewer.
      t=t.replace(/^\([Il]\)/,"(1)").replace(/^\(D(?=[\u4e00-\u9fff])/,"(1)")
        .replace(/(\d+)、(\d+d)/g,"$1～$2").replace(/([A-Z])—(?=[A-Z](?:—|\())/g,"$1→")
        .replace(/加人(?=体积分数|pH)/g,"加入").replace(/进人/g,"进入")
        .replace(/H202(?=溶液|酶|就|的|变)/g,"H₂O₂")
        .replace(/还原型辅酶0(?=\(\d+分)/g,"还原型辅酶Ⅰ)");
      return t;
    })).filter(t=>t&&!/第\d+页[,，]?共\d+页/.test(t));
    const all=lines.join("\n");
    const subject=all.match(/(生物|物理|化学|数学|语文|英语|历史|地理|政治|科学)(?:学)?(?:参考)?答案/)?.[1]||"";
    const choice=all.match(/单项选择题.*?共(\d+)小题.*?每小题([\d.]+)分.*?共([\d.]+)分/);
    const answers=all.match(/^答案[:：]?([A-H]+)$/m);
    const section=all.match(/非选择题.*?共(\d+)小题.*?共([\d.]+)分/);
    const output=[];
    if (choice) output.push("单选 "+choice[1]+"题 每题"+choice[2]+"分 共"+choice[3]+"分 "+(answers?.[1]||""));
    if (section) output.push("非选择 "+section[1]+"题 共"+section[2]+"分");
    let started=false;
    for (const t of lines) {
      const m=t.match(/^(?:第)?(\d{1,3})[题.、·:：]?(?:[【〖\[]?(?:参考)?(?:答案|评分|解析)[^()]{0,25}?[】〗\]]?)?\((?:共|满分)?(\d+(?:\.\d+)?)分\)(.*)$/);
      if (m) {
        started=true;
        output.push("",m[1]+"题("+m[2]+"分)");
        if (m[3]) output.push(m[3].replace(/(?<=\))(?=\(\d+\))/g,"\n"));
      } else if (started) {
        const line=t.replace(/(?<=\))(?=\(\d+\))/g,"\n");
        if (/^\(\d+\)/.test(line)||/^\d+题\([\d.]+分\)$/.test(output[output.length-1])) output.push(line);
        else output[output.length-1]+=line;
      }
    }
    const source=output.join("\n").trim();
    return {subject, name:lines[0]?.match(/考试|评价|检测|联考|月考|期中|期末/)?lines[0]:"",
      source:pages.some(p=>p.scan)&&/Na[+⁺一—-]*K[+⁺]?泵/.test(source)
        ?source.replace(/Na[+⁺]?[一—-]K[+⁺]?泵/g,"Na⁺－K⁺泵")
          .replace(/Na\+?(?=[的、和增顺浓])/g,"Na⁺").replace(/K\+?(?=[时需])/g,"K⁺"):source};
  }
  function parse(source,step) {
    const rows=[],errors=[],seen=new Set();
    const eq=(a,b)=>Math.abs(a-b)<1e-7;
    const unit=n=>Number.isFinite(n)&&n>0&&n<100000&&Number(step)>0&&eq(n/step,Math.round(n/step));
    let q,section,count=0,total=0,choices=0;
    const add=(question,max,answer,criteria)=>{
      if (seen.has(question)) errors.push("题号重复 "+question);
      seen.add(question);
      if (!unit(max)) errors.push(question+" 分值与步长不符");
      if (!answer||!criteria) errors.push(question+" 缺少答案或细则");
      rows.push({question,maxScore:String(+max.toFixed(4)),step:String(step),answer,criteria});
    };
    function finish() {
      if (!q) return;
      const parts=q.parts;
      const sum=parts.reduce((n,p)=>n+Number(p.maxScore),0);
      if (!eq(sum,q.max)) errors.push(q.id+" 题采分点合计 "+(+sum.toFixed(4))+" 分，应为 "+q.max+" 分");
      if (!parts.length) errors.push(q.id+" 题没有采分点");
      if (!q.single) add(q.id,q.max,...["answer","criteria"].map(k=>parts.map((p,i)=>"（"+(i+1)+"）"+p[k]).join("\n")));
      count++;total+=q.max;
      q=null;
    }
    for (const raw of source.split(/\r?\n/)) {
      const line=clean(raw);
      if (!line) continue;
      let m=line.match(/^单选(\d+)题每题([\d.]+)分共([\d.]+)分([A-H]*)$/);
      if (m) {
        if (q||choices||+m[1]!==m[4].length||!eq(+m[1]*+m[2],+m[3])) errors.push("单选题数量、答案长度或总分有误");
        choices=m[4].length;
        [...m[4]].forEach((a,i)=>add(String(i+1),+m[2],a,"单选 "+a+" 得"+m[2]+"分，其他答案不得分。"));
        continue;
      }
      m=line.match(/^非选择(\d+)题共([\d.]+)分$/);
      if (m) {if(section) errors.push("重复的非选择题汇总"); section=m;continue;}
      m=line.match(/^(\d{1,3})题\((\d+(?:\.\d+)?)分\)$/);
      if (m) {finish();q={id:m[1],max:+m[2],parts:[]};continue;}
      if (!q) {errors.push("无法识别题头 "+line.slice(0,18));continue;}
      const sub=line.match(/^\((\d+)\)/);
      if ((!sub&&q.parts.length)||q.single||(sub&&+sub[1]!==q.parts.length+1))
        errors.push(q.id+" 题小问序号不连续，请每行填写一个小问");
      q.single=!sub;
      const id=q.id+(sub?"."+sub[1]:"");
      const body=line.slice(sub?.[0].length||0);
      let offset=0,sum=0;
      const points=[],rules=[];
      for (const mark of body.matchAll(/\((\d+(?:\.\d+)?)分(?:[,，、;；]?([^()]*))?\)/g)) {
        const answer=body.slice(offset,mark.index).replace(/^[，,；;]+|[，,；;]+$/g,"");
        offset=mark.index+mark[0].length;
        const n=Number(mark[1]), note=mark[2]||"";
        if (!unit(n)) errors.push(id+" 有无效分值或与步长不符");
        for (const part of note.matchAll(/(?:给|得|扣)(\d+(?:\.\d+)?)分/g)) {
          if (+part[1]>n||(+part[1]!==0&&!unit(+part[1]))) errors.push(id+" 特殊给分超出分值或与步长不符");
        }
        if (!answer) {
          let subtotal=0,j=points.length;
          while(j>0&&subtotal<n-1e-7) subtotal+=points[--j].n;
          if (!eq(subtotal,n)||!points.length) errors.push(id+" 的分组小计不符");
          if (note) rules.push("第"+(j+1)+"至"+points.length+"点共同要求（不重复计分）"+note);
          continue;
        }
        if (/分[)）]|^\d+题\(|\(\d+\)/.test(answer)) errors.push(id+" 存在无法拆分的标记");
        points.push({answer,n});
        sum+=n;
        rules.push(points.length+". "+answer+"【"+n+"分】"+note);
      }
      if (offset!==body.length||!points.length) errors.push(id+" 存在未标注分值的文字，请检查括号和分值");
      add(id,sum,points.map(p=>p.answer).join("；"),rules.join("\n"));
      q.parts.push(rows[rows.length-1]);
    }
    finish();
    if (section&&(+section[1]!==count||!eq(+section[2],total))) errors.push("非选择题数量或总分不符，应为"+section[1]+"题 "+section[2]+"分");
    if (!rows.length) errors.push("未发现可导入的题目");
    return {rows,errors,choices,count,total:+total.toFixed(4),section:!!section};
  }
  return {prepare,parse};
})();
if (typeof module!=="undefined") module.exports=pdfRules;
