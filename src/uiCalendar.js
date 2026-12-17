'use strict'
const {Modal, Notice, setIcon}=require('obsidian')

// Dates are civil days from the vault. UTC here is only a calendar for arithmetic;
// no conversion of the user's local "today" to an instant or another timezone.
const first='0001-01-01', last='9999-12-31'
function day(y,m,d){
  const t=new Date(0)
  t.setUTCFullYear(y,m-1,d)
  const year=t.getUTCFullYear()
  if(year<1||year>9999)return null
  return t.toISOString().slice(0,10)
}
const parts=s=>s.split('-').map(Number)
const valid=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&s===day(...parts(s))
const offset=s=>(new Date(s+'T00:00:00Z').getUTCDay()+6)%7
function add(s,n){
  const [y,m,d]=parts(s)
  return day(y,m,d+n)||(n<0?first:last)
}
function monthAt(y,m,d){
  const end=day(y,m+1,0)
  return end?day(y,m,Math.min(d,parts(end)[2])):null
}
const modes={day:'日',week:'周',month:'月',range:'自选区间'}
const weekdays=['一','二','三','四','五','六','日']
function btn(parent,cls,text,action,icon){
  const b=parent.createEl('button',{cls,type:'button',attr:{'aria-label':text}})
  if(icon){setIcon(b,icon);b.title=text}else b.setText(text)
  b.onclick=action
  return b
}
function option(el,value,label){el.createEl('option',{value:String(value),text:label})}
const short=s=>Number(s.slice(5,7))+'月'+Number(s.slice(-2))+'日'

module.exports=class Calendar extends Modal{
  constructor(plugin,anchorDate){
    super(plugin.app)
    this.plugin=plugin
    this.today=plugin.tasks.today()
    this.cursor=valid(anchorDate)?anchorDate:this.today
    this.records=new Set((plugin.calendarData||plugin.tasks).dates())
    this.mode='day'
    this.modalEl.classList.add('pos-dialog','pos-calendar')
  }
  onOpen(){
    this.setTitle('日历')
    const root=this.contentEl
    const bar=root.createDiv({cls:'pc-modes',attr:{role:'group','aria-label':'查看范围'}})
    this.buttons={}
    for(const [key,name] of Object.entries(modes)){
      const b=btn(bar,'pc-mode',name,()=>{
        if(this.mode===key)return
        this.mode=key
        if(key==='range'){
          this.start.value=this.end.value=this.cursor
          this.awaitingEnd=false
        }
        this.render()
      })
      b.dataset.mode=key
      this.buttons[key]=b
    }
    const nav=root.createDiv('pc-nav')
    this.prev=btn(nav,'pc-prev','上个月',()=>this.shift(-1),'chevron-left')
    this.year=nav.createEl('select',{cls:'pc-year',attr:{'aria-label':'年份'}})
    this.month=nav.createEl('select',{cls:'pc-month',attr:{'aria-label':'月份'}})
    for(let n=1;n<=12;n++)option(this.month,n,n+'月')
    this.year.onchange=this.month.onchange=()=>this.go(monthAt(+this.year.value,+this.month.value,parts(this.cursor)[2]))
    this.next=btn(nav,'pc-next','下个月',()=>this.shift(1),'chevron-right')
    btn(nav,'pc-today','今天',()=>this.go(this.plugin.tasks.today(),true))
    const week=root.createDiv('pc-labels')
    weekdays.forEach(w=>week.createSpan({text:w}))
    this.grid=root.createDiv({cls:'pc-grid',attr:{role:'group'}})
    this.grid.onkeydown=e=>this.key(e)
    this.inputs=root.createDiv('pc-inputs')
    this.start=this.dateField('pc-start','开始日期')
    this.inputs.createSpan({text:'至'})
    this.end=this.dateField('pc-end','结束日期')
    const footer=root.createDiv('pc-footer')
    footer.createSpan({cls:'pc-legend',text:'已有记录'})
    this.summary=footer.createSpan({cls:'pc-summary',attr:{'aria-live':'polite'}})
    this.view=btn(footer,'pc-view mod-cta','查看',()=>this.commit())
    this.render(true)
  }
  dateField(cls,name){
    const el=this.inputs.createEl('input',{cls,type:'date',attr:{'aria-label':name,min:first,max:last}})
    el.oninput=()=>{
      this.awaitingEnd=false
      if(valid(el.value))this.cursor=el.value
      this.render()
    }
    el.onkeydown=e=>{
      if(e.key==='Enter'&&!e.isComposing){e.preventDefault();this.commit()}
    }
    return el
  }
  bounds(){
    const s=this.cursor,[y,m]=parts(s)
    if(this.mode==='week')return [add(s,-offset(s)),add(s,6-offset(s))]
    if(this.mode==='month')return [day(y,m,1),day(y,m+1,0)]
    if(this.mode==='range')return [this.start.value,this.end.value]
    return [s,s]
  }
  go(s,focus=false){
    if(!valid(s))return
    this.cursor=s
    this.render(focus)
  }
  shift(delta,focus=false){
    const [y,m,d]=parts(this.cursor)
    this.go(monthAt(y,m+delta,d),focus)
  }
  key(e){
    if(e.ctrlKey||e.metaKey||e.altKey||e.isComposing)return
    const deltas={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7,Home:-offset(this.cursor),End:6-offset(this.cursor)}
    if(e.key in deltas){
      e.preventDefault();e.stopPropagation()
      this.go(add(this.cursor,deltas[e.key]),true)
    }else if(e.key==='PageUp'||e.key==='PageDown'){
      e.preventDefault();e.stopPropagation()
      this.shift((e.key==='PageUp'?-1:1)*(e.shiftKey?12:1),true)
    }
  }
  choose(date){
    this.cursor=date
    if(this.mode==='day')return this.commit()
    if(this.mode==='range'){
      if(this.awaitingEnd){
        const a=this.start.value
        this.start.value=date<a?date:a
        this.end.value=date<a?a:date
      }else{
        this.start.value=date
        this.end.value=''
      }
      this.awaitingEnd=!this.awaitingEnd
    }
    this.render(true)
  }
  async commit(){
    const [start,end]=this.bounds()
    if(this.sent||!valid(start)||!valid(end)||start>end)return
    this.sent=true
    const single=this.mode==='day'
    this.close()
    try{
      if(single)await this.plugin.calendarDay(start)
      else await this.plugin.period(start,end)
    }catch(err){new Notice(err.message||String(err),6500)}
  }
  render(focus=false){
    this.today=this.plugin.tasks.today()
    const recorded=this.records
    const [y,m]=parts(this.cursor)
    const [start,end]=this.bounds()
    const complete=valid(start)&&valid(end)&&start<=end
    for(const [mode,b] of Object.entries(this.buttons))b.setAttribute('aria-pressed',String(this.mode===mode))
    // Keep the year picker short, including every year that already has a note.
    if(!this.year.options.length||!Array.from(this.year.options).some(o=>+o.value===y)){
      const years=new Set([...this.records,this.today].filter(valid).map(s=>parts(s)[0]))
      for(let n=Math.max(1,y-50);n<=Math.min(9999,y+50);n++)years.add(n)
      this.year.empty()
      for(const n of [...years].sort((a,b)=>a-b))option(this.year,n,n+'年')
    }
    this.year.value=String(y);this.month.value=String(m)
    this.prev.disabled=y===1&&m===1
    this.next.disabled=y===9999&&m===12
    this.grid.setAttribute('aria-label',y+'年'+m+'月')
    this.grid.empty()
    const leading=offset(day(y,m,1))
    let selected
    for(let i=0;i<42;i++){
      const iso=day(y,m,i-leading+1)
      if(!iso){this.grid.createSpan();continue}
      const exists=recorded.has(iso),today=iso===this.today
      const b=btn(this.grid,'pc-day',String(parts(iso)[2]),()=>this.choose(iso))
      b.dataset.date=iso
      b.tabIndex=iso===this.cursor?0:-1
      const label=iso+' 星期'+weekdays[i%7]+(today?'，今天':'')+(exists?'，已有记录':'')
      b.setAttribute('aria-label',label);b.title=label
      if(today)b.setAttribute('aria-current','date')
      if(exists)b.addClass('has-record')
      if(iso.slice(0,7)!==this.cursor.slice(0,7))b.addClass('outside')
      if(iso===this.cursor){selected=b;b.addClass('is-selected')}
      const inRange=complete&&iso>=start&&iso<=end
      if(inRange&&this.mode!=='day')b.addClass('in-range')
      if(iso===start||iso===end)b.addClass('endpoint')
      b.setAttribute('aria-pressed',String(inRange||iso===start))
    }
    this.inputs.hidden=this.mode!=='range'
    this.view.hidden=this.mode==='day'
    this.view.disabled=!complete
    const action=this.mode==='week'?'查看周记录':this.mode==='month'?'查看月记录':'查看区间'
    this.view.setText(action);this.view.setAttribute('aria-label',action)
    this.summary.toggleClass('is-error',!complete&&!this.awaitingEnd)
    let summary=''
    if(this.mode==='range'){
      if(!complete)summary=this.awaitingEnd?'请选择结束日期':!start||!end?'请填写起止日期':'结束日期不能早于开始日期'
    }else if(this.mode==='week')summary=short(start)+' – '+short(end)
    else if(this.mode==='month')summary=y+'年'+m+'月'
    this.summary.setText(summary)
    if(focus)selected?.focus({preventScroll:true})
  }
  onClose(){this.contentEl.empty()}
}
