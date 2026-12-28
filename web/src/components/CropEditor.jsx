import {useLayoutEffect, useRef, useState} from "react";

const center={zoom:1,x:0,y:0};
const clamp=value=>Math.max(-100,Math.min(100,value));

export default function CropEditor({image,canvas,disabled}){
  const [crop,setCrop]=useState(center);
  const drag=useRef(null);
  const {naturalWidth:w,naturalHeight:h}=image;
  const edge=Math.min(1024,w,h);
  const side=Math.min(w,h)/crop.zoom;
  const xRange=(w-side)/2, yRange=(h-side)/2;

  useLayoutEffect(()=>{
    const ctx=canvas.current.getContext("2d");
    ctx.fillStyle="white";
    ctx.fillRect(0,0,edge,edge);
    ctx.imageSmoothingQuality="high";
    ctx.drawImage(image,xRange*(1-crop.x/100),yRange*(1-crop.y/100),
      side,side,0,0,edge,edge);
  },[canvas,image,edge,side,crop,xRange,yRange]);

  function start(e){
    if(disabled||!e.isPrimary||e.button!==0)return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current={x:e.clientX,y:e.clientY,crop,scale:side/e.currentTarget.clientWidth};
  }
  function move(e){
    const d=drag.current;
    if(disabled||!d||!e.isPrimary||!e.currentTarget.hasPointerCapture(e.pointerId))return;
    setCrop({...d.crop,
      x:xRange?clamp(d.crop.x+(e.clientX-d.x)*d.scale*100/xRange):0,
      y:yRange?clamp(d.crop.y+(e.clientY-d.y)*d.scale*100/yRange):0});
  }
  function nudge(e){
    const step={ArrowLeft:[-5,0],ArrowRight:[5,0],ArrowUp:[0,-5],ArrowDown:[0,5]}[e.key];
    if(disabled||!step)return;
    e.preventDefault();
    setCrop({...crop,x:xRange?clamp(crop.x+step[0]):0,y:yRange?clamp(crop.y+step[1]):0});
  }
  function slider(field,label,enabled){
    const zoom=field==="zoom";
    return <label>{label}
      <input type="range" min={zoom?1:-100} max={zoom?3:100} step={zoom?0.05:1}
        disabled={disabled||!enabled} value={crop[field]}
        aria-valuetext={zoom?Math.round(crop.zoom*100)+"%":Math.round(crop[field])+"%"}
        onChange={e=>setCrop({...crop,[field]:Number(e.target.value)})}/>
    </label>;
  }
  return <div className="crop-editor">
    <canvas ref={canvas} width={edge} height={edge} tabIndex={0}
      aria-label="Square photo preview. Drag or use the arrow keys to move the image."
      onKeyDown={nudge} onPointerDown={start} onPointerMove={move}
      onLostPointerCapture={()=>{drag.current=null;}}/>
    <div>
      <p>Drag to position your photo or use the sliders. Zoom in for more room to move.</p>
      {slider("zoom","Zoom",true)}
      {slider("x","Horizontal position",xRange>0)}
      {slider("y","Vertical position",yRange>0)}
      <button className="link" type="button" disabled={disabled} onClick={()=>setCrop(center)}>Reset crop</button>
    </div>
  </div>;
}
