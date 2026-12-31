import { useState } from "react";
import { localPreview } from "./guided";

export function VisualCompare({ ko }: {ko:boolean}) {
  const t = (en:string,kr:string) => ko ? kr : en;
  const [urls,setUrls] = useState(["http://localhost:3000/","http://localhost:5173/"]);
  const [frames,setFrames] = useState<string[]>([]);
  const [pics,setPics] = useState(["",""]);
  const [slider,setSlider] = useState(50);
  const [images,setImages] = useState(false);
  const [error,setError] = useState("");
  const names = [t("Before","변경 전"),t("After","변경 후")];
  return <section className="visual-compare">
    <div className="desk-options">
      <button aria-pressed={!images} onClick={()=>{setImages(false);setError("");}}>{t("Local previews","실행 화면")}</button>
      <button aria-pressed={images} onClick={()=>{setImages(true);setError("");}}>{t("Screenshots","스크린샷")}</button>
    </div>
    <p>{images ? t("Choose two images to reveal the changes.","두 이미지를 선택하고 경계선을 움직여 비교하세요.") :
      t("Enter the two running local server URLs. If embedding is blocked, use screenshots.",
        "원본과 작업본의 실행 중인 로컬 서버 주소를 입력하세요. 화면 삽입이 차단되면 스크린샷을 사용하세요.")}</p>
    <div className="visual-grid">{names.map((name,i)=><label key={name}>{name}
      {images ? <input type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>{
        const f=e.target.files?.[0];
        if (!f) return;
        if (f.size>16000000 || !["image/png","image/jpeg","image/webp"].includes(f.type)) {
          setError(t("PNG, JPEG or WebP up to 16 MB","PNG, JPEG, WebP 파일을 16MB 이하로 선택하세요.")); return;
        }
        const reader = new FileReader();
        reader.onload=()=>{setError(""); setPics(prev=>prev.map((s,j)=>j===i?String(reader.result):s));};
        reader.readAsDataURL(f);
      }}/> : <input className="compare-check-input" value={urls[i]} onChange={e=>{
        setUrls(urls.map((s,j)=>i===j?e.target.value:s)); setFrames([]);
      }}/>}
    </label>)}</div>
    {error && <p role="alert">{error}</p>}
    {!images && <>
      <button className="preset-btn primary" onClick={()=>{
        try { setFrames(urls.map(localPreview)); setError(""); }
        catch { setError(t("Use localhost addresses.","localhost 또는 127.0.0.1 주소를 사용하세요.")); }
      }}>{t("Show both","나란히 보기")}</button>
      <div className="visual-grid">{frames.map((url,i)=><iframe key={i} src={url} title={names[i]}
        sandbox="allow-scripts allow-forms allow-same-origin" referrerPolicy="no-referrer"/>)}</div>
    </>}
    {images && pics.every(Boolean) && <>
      <div className="visual-overlay">
        <img src={pics[1]} alt={names[1]}/>
        <img src={pics[0]} alt={names[0]} style={{clipPath:"inset(0 "+(100-slider)+"% 0 0)"}}/>
        <i style={{left:slider+"%"}}/>
      </div>
      <input type="range" aria-label={t("Reveal before","변경 전 표시 비율")} value={slider} onChange={e=>setSlider(+e.target.value)}/>
    </>}
  </section>;
}
