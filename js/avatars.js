const PRESETS = ['🌙','🕌','🕋','📖','📿','🌟'];
export function setAvatar(element,value) {
  element.replaceChildren();
  if(value==='logo'||(typeof value==='string'&&value.length<=12000&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+={0,2}$/.test(value))) {
    const img=document.createElement('img');img.className='player-avatar-image';
    img.src=value==='logo'?'assets/images/icon-192.png':value;img.alt='';img.width=32;img.height=32;
    element.append(img);
  } else element.textContent=PRESETS.includes(value)?value:'🌙';
}
