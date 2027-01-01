(function(root){
  "use strict";
  const words=Object.fromEntries(`sheet|条码画布|條碼畫布|Canvas|Lienzo|キャンバス
disc|条码转盘|條碼轉盤|Turntable|Plato|ターンテーブル
paper|纸张尺寸|紙張尺寸|Paper size|Papel|用紙サイズ
size|盘面尺寸|盤面尺寸|Disc size|Tamaño del disco|円盤サイズ
custom|自定义|自訂|Custom|Personalizado|カスタム
wide|宽度|寬度|Width|Ancho|幅
high|高度|高度|Height|Alto|高さ
dia|直径|直徑|Diameter|Diámetro|直径
bore|中心孔径|中心孔徑|Bore|Orificio|中心穴径
switch|横竖切换|橫豎切換|Rotate sheet|Girar hoja|縦横切替
grid|网格|網格|Grid|Cuadrícula|グリッド
snap|吸附|吸附|Snap|Ajustar|吸着
insert|添加条码|加入條碼|Add barcode|Añadir código|コード追加
upload|导入图片|匯入圖片|Import images|Importar imágenes|画像を読み込む
score|当前乐谱|目前樂譜|Current score|Partitura actual|現在の楽譜
voice|当前声轨|目前聲軌|Voice strip|Pista de voz|現在の音声
platter|当前转盘|目前轉盤|Current disc|Disco actual|現在の円盤
bars|等距条纹|等距條紋|Even bars|Barras iguales|等間隔
add|添加|加入|Add|Añadir|追加
title|把条码拖到这里|把條碼拖到這裡|Drop barcodes here|Suelta códigos aquí|画像をドロップ
subtitle|也可导入乐谱、声轨或转盘|也可匯入樂譜、聲軌或轉盤|Or add a score, voice or disc|O añade partitura, voz o disco|楽譜・音声・円盤も追加できます
hint|拖动排版，拉角点缩放。网格和选框不会导出。|拖曳排版，拉角點縮放。網格和選框不會匯出。|Drag to place. Resize from corners. Guides do not print.|Arrastra y escala desde las esquinas. Las guías no se imprimen.|ドラッグで移動、角で拡縮。ガイドは印刷されません。
layers|图层|圖層|Layers|Capas|レイヤー
lock|保持比例|保持比例|Lock ratio|Proporción fija|比率固定
rotate|旋转|旋轉|Rotate|Girar|回転
copy|复制|複製|Duplicate|Duplicar|複製
del|删除|刪除|Delete|Borrar|削除
raise|上移一层|上移一層|Raise|Subir|前面へ
lower|下移一层|下移一層|Lower|Bajar|背面へ
center|居中|置中|Center|Centrar|中央
overflow|有图层超出纸张，导出会裁切。|有圖層超出紙張，匯出會裁切。|Layers outside the sheet will be clipped.|Se recortará lo que salga del papel.|用紙の外側は切り取られます。
emptyScore|请先在乐谱编写中添加音符。|請先在樂譜編寫中加入音符。|Add notes in the score editor first.|Añade notas en el editor.|楽譜に音符を追加してください。
emptyVoice|请先在语音转条码中选择或导入声音。|請先在語音轉條碼中選擇或匯入聲音。|Choose or import a voice strip first.|Elige o importa una pista primero.|先に音声バーコードを選んでください。
perform|送去演奏|送去演奏|Play sheet|Tocar hoja|演奏画面へ
toSheet|放入画布|放入畫布|To canvas|Al lienzo|キャンバスへ
toDisc|放入转盘|放入轉盤|To disc|Al disco|円盤へ
print|打印|列印|Print|Imprimir|印刷
tiles|A4 拼接|A4 拼接|Tile A4|Mosaico A4|A4 分割
export|印刷与导出|列印與匯出|Print & export|Imprimir y exportar|印刷・出力
printHint|按实际大小 100% 打印。SVG 保留毫米尺寸，打印前请核对纸张与边距。|按實際大小 100% 列印。SVG 保留毫米尺寸，列印前請核對紙張與邊距。|Print at 100%. SVG keeps mm units. Check paper and margins.|Imprime al 100%. SVG conserva mm. Revisa papel y márgenes.|倍率100%で印刷。SVGはmm単位。用紙と余白を確認してください。
big|超出位图上限，请降低 DPI 或导出 SVG。|超出點陣圖上限，請降低 DPI 或匯出 SVG。|Too many pixels. Lower DPI or use SVG.|Baja los DPI o usa SVG.|DPIを下げるかSVGを使ってください。
error|无法处理，请检查文件或尺寸。|無法處理，請檢查檔案或尺寸。|Check the file or dimensions.|Revisa el archivo o tamaño.|ファイルやサイズを確認してください。
start|启动转盘|啟動轉盤|Start|Iniciar|回転開始
stop|停止|停止|Stop|Parar|停止
rev|反转|反轉|Reverse|Invertir|逆回転
rpm|转速|轉速|Speed|Velocidad|回転数
inertia|搓碟惯性|搓碟慣性|Scratch inertia|Inercia del plato|スクラッチの慣性
damping|自由滑行阻尼|自由滑行阻尼|Free spin damping|Fricción del giro libre|空転時の抵抗
brake|按住减速|按住減速|Touch brake|Frenado|押したときの減速
return|松手回速|放手回速|Motor return|Recuperación|離したときの加速
inertiaHint|阻尼越低，松手后滑行越久。调到 100% 即可松手停盘。减速和回速时间仅在电机开启时生效。|阻尼越低，放手後滑行越久。調到 100% 即可放手停盤。減速和回速時間僅在馬達啟動時生效。|Lower damping gives a longer free spin. At 100% the disc stops on release. Brake and return times apply with the motor on.|Con menos fricción, el disco gira más tiempo. Al 100% se para al soltarlo. Los tiempos se aplican con el motor encendido.|抵抗を下げるほど長く回ります。100% では手を離すと止まります。減速と加速の時間はモーター作動時に適用されます。
reference|十环原型|十環原型|Ten rings|Diez anillos|10リング
fan|风扇琴|風扇琴|Fan harp|Arpa|扇風琴
voices|语音唱片|語音唱片|Voice disc|Voces|音声盤
ring|环|環|Ring|Anillo|リング
spot|光点切向宽度|光點切向寬度|Spot along arc|Ancho del punto|円周方向の光点幅
reduce|适配打印密度|適配列印密度|Fit to DPI|Ajustar a DPI|印刷密度に調整
restoreVoice|恢复原始列|還原原始列|Restore columns|Restaurar columnas|元に戻す
adaptInfo|按所选 DPI 减少此环的灰度列，时长不变，高频会减少。|按所選 DPI 減少此環的灰階列，時長不變，高頻會減少。|Fewer columns at the selected DPI. Keeps duration, reduces treble.|Reduce columnas y agudos según los DPI sin cambiar la duración.|指定DPIで列数を減らします。長さは同じで高域が減ります。
rings|环数|環數|Rings|Anillos|リング数
inner|起始半径|起始半徑|Start radius|Radio inicial|開始半径
margin|外圈留白|外圈留白|Outer margin|Margen|外側余白
counts|每圈条数|每圈條數|Bars / turn|Barras / vuelta|本数
duty|黑条占比|黑條佔比|Black ratio|Negro|黒の比率
length|黑弧长|黑弧長|Arc length|Arco|黒弧長
width|径向宽度|徑向寬度|Band width|Ancho radial|リング幅
phase|起始角度|起始角度|Start angle|Ángulo inicial|開始角度
uniform|宽度与占比应用到全部环|寬度與占比套用到全部環|Apply width and ratio to all rings|Aplicar ancho y proporción a todos|幅と比率を全リングに適用
point|直接甩动盘面，松手后自由滑行，再按住刹停。启动电机后，按住减速，松手回速。在「搓碟惯性」中调节阻尼和时间。拖动红点换环。|直接甩動盤面，放手後自由滑行，再按住煞停。啟動馬達後，按住減速，放手回速。在「搓碟慣性」中調整阻尼和時間。拖曳紅點換環。|Flick the disc to spin freely and touch it again to stop. With the motor running, hold to brake and release to regain speed. Adjust damping and timing under Scratch inertia. Drag the red dot to switch rings.|Impulsa el disco y vuelve a tocarlo para pararlo. Con el motor encendido, mantén para frenar y suelta para recuperar la velocidad. Ajusta la fricción y los tiempos en Inercia del plato. Mueve el punto rojo para cambiar de anillo.|盤を弾くと惰性で回り、もう一度押さえると止まります。モーター作動中は押さえると減速し、離すと元の速度に戻ります。「スクラッチの慣性」で抵抗や時間を調整できます。赤い点を動かすとリングが切り替わります。
scratch|手动搓碟|手動搓碟|Scratch|Scratch|スクラッチ
pick|换环|換環|Move head|Cambiar pista|リング選択
keys|按环号旁的键换环。在盘面上滚动滚轮调速，上滚加速，下滚减速。|按環號旁的鍵換環。在盤面上滾動滾輪調速，上滾加速，下滾減速。|Use the keys to switch rings. Scroll up over the deck to speed up or down to slow down.|Usa las teclas para cambiar de anillo. Sobre el plato, gira la rueda hacia arriba para acelerar o hacia abajo para frenar.|番号の横のキーでリングを切り替えます。盤上でホイールを上に回すと加速、下に回すと減速します。
hands|甩动盘面，按住刹停。另一指滑过环号换轨。|甩動盤面，按住煞停。另一指滑過環號換軌。|Flick to spin, hold to brake. Slide another finger across the ring numbers.|Impulsa el disco y toca para frenar. Desliza otro dedo por los números.|盤を弾いて回し、押さえて止めます。もう片方の指で番号をなぞって切り替えます。
scratchHint|甩动盘面，按住刹停。拖动红点换环。|甩動盤面，按住煞停。拖曳紅點換環。|Flick to spin, hold to brake. Drag the red dot to switch rings.|Impulsa el disco y toca para frenar. Mueve el punto rojo para cambiar de anillo.|盤を弾いて回し、押さえて止めます。赤い点でリングを選べます。
pickHint|在盘面上滑动光点，启动后连续读码。|在盤面上滑動光點，啟動後連續讀碼。|Drag across rings and start the motor to scan.|Desliza el punto por los anillos e inicia el motor.|光点を動かし、回転を開始して読み取ります。
set|盘面设置|盤面設定|Disc setup|Configurar disco|円盤設定
source|环内容|環內容|Ring source|Contenido|リング内容
bind|导入音频或条码图|匯入音訊或條碼圖|Import audio or strip|Audio o imagen|音声・画像を読込
native|原尺寸|原尺寸|Actual size|Tamaño real|原寸
shared|导入文件也会更新语音转条码中的当前声轨。|匯入檔案也會更新語音轉條碼中的目前聲軌。|Imported files also update the current voice strip.|El archivo también actualiza la pista de voz.|読み込むと音声バーコードの現在の音源も変わります。
normal|匹配原速|匹配原速|Original speed|Velocidad original|原速に合わせる
voiceHint|一圈一句，所有环共用同一转速。低于所需分辨率时，建议放大盘面或降低采样密度。|一圈一句，所有環共用同一轉速。解析度不足時可放大盤面或降低取樣密度。|One clip per turn. All rings share speed. For fine detail enlarge the disc or lower sample density.|Un clip por vuelta. Si falta resolución, amplía el disco o reduce la densidad.|一周に一音声。全リング同速。解像度不足時は直径を拡大するかサンプル数を減らしてください。
guide|外径和孔径裁切线|外徑和孔徑裁切線|Cut guides|Guías de corte|カット線
fit|适合窗口|符合視窗|Fit|Ajustar|全体
lane|按从内到外编号|由內向外編號|Inside to outside|Del centro al borde|内側から外側へ
required|内缘每列一点约需|內緣每列一點約需|Inner edge needs about|Borde interior requiere|内周の目安
gap|环间留白|環間留白|Between rings|Entre anillos|リング間
volume|音量|音量|Volume|Volumen|音量
undo|撤销|復原|Undo|Deshacer|元に戻す
redo|重做|重做|Redo|Rehacer|やり直す`.split("\n").map(row=>{
    const [key,...values]=row.split("|");
    return [key,values];
  }));
  const t=key=>words[key]?.[["zh-CN","zh-TW","en","es","ja"].indexOf(BarcoderI18n.locale)]||key;
  const label=key=>'<span data-press="'+key+'"></span>';
  const button=(id,key,cls="btn btn-secondary")=>'<button type="button" class="'+cls+'" id="'+id+'">'+label(key)+'</button>';
  const field=(id,key,min,max,unit="",step=.1)=>'<label class="p-num"><span id="'+id+'-label" data-press="'+key+'"></span><span><input id="'+id+'" type="number" min="'+min+'" max="'+max+'" step="'+step+'"><small>'+unit+'</small></span></label>';
  const mm=(id,key,min=.1,max=1200)=>field(id,key,min,max,"mm");
  const slider=(key,max=1200,unit="ms")=>'<div>'+field("p-"+key,key,0,max,unit,1)+
    '<input type="range" id="p-'+key+'-slider" min="0" max="'+max+'" aria-labelledby="p-'+key+'-label"></div>';
  const check=(id,key,on=true)=>'<label class="p-check"><input id="'+id+'" type="checkbox" '+(on?"checked":"")+'>'+label(key)+'</label>';
  const options=keys=>keys.map(k=>'<option data-press="'+k+'" value="'+k+'"></option>').join("");
  const voices='<option>Hello</option><option value="ILoveYou">I Love You</option><option value="ThankYou">Thank You</option>';
  const section=(key,content)=>'<div class="p-section"><h3>'+label(key)+'</h3>'+content+'</div>';
  const html=`
    <div class="p-stage">
      <div class="p-tools">
        <div class="sheet-only p-row">
          <label class="file-label">${label("upload")}<input id="p-upload" type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif,image/bmp,image/svg+xml"></label>
          ${button("p-perform","perform")}
        </div>
        <div class="disc-only p-row">
          <div class="p-tabs" id="p-presets">${["reference","fan","voices"].map(k=>button("p-"+k,k)).join("")}</div>
        </div>
        <div class="p-row p-history">${button("p-back","undo")}${button("p-next","redo")}</div>
      </div>
      <div class="sheet-only">
        <div class="p-board" id="p-board">
          <div id="p-paper" tabindex="0">
            <canvas id="p-sheet"></canvas>
            <div id="p-empty">
              <svg viewBox="0 0 72 50"><path d="M2 12V2H12M60 2H70V12M70 38V48H60M12 48H2V38M15 13V37M20 13V37M26 13V37M29 13V37M35 13V37M42 13V37M46 13V37M53 13V37M57 13V37"/></svg>
              <b data-press="title"></b><span data-press="subtitle"></span>
            </div>
            <div id="p-selection" hidden>${["nw","ne","sw","se"].map(k=>'<i data-corner="'+k+'"></i>').join("")}</div>
          </div>
        </div>
        <div class="p-row p-zoom"><output id="p-paper-info"></output>${check("p-grid","grid")}${check("p-snap","snap",false)}
          <select aria-label="Zoom" id="p-zoom">${options(["fit"])}<option>125%</option><option>150%</option><option>200%</option><option>300%</option></select>
        </div>
        <p class="p-note" data-press="hint"></p>
        <p id="p-overflow" class="p-warning" data-press="overflow" hidden></p>
      </div>
      <div class="disc-only p-performance">
        <div class="p-deck">
          <canvas id="p-wheel" tabindex="0" width="1400" height="1400" aria-describedby="p-gesture-hint"></canvas>
          <div class="p-hand" aria-hidden="true">SCRATCH</div>
          <button type="button" id="p-focus" class="icon" aria-pressed="false">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M3 9V3H9M15 3H21V9M3 15V21H9M15 21H21V15"/>
              <path d="M9 3V9H3M21 9H15V3M3 15H9V21M15 21V15H21"/>
            </svg>
          </button>
          <div class="p-deck-label top"><span>Ø</span><output id="p-dia-read"></output></div>
          <div class="p-deck-label bottom"><span>RPM</span><output id="p-speed-read"></output></div>
          <div class="p-deck-label end"><span>TRACK</span><output id="p-ring-read"></output></div>
        </div>
        <div id="p-pads"></div>
        <div class="p-transport">
          ${button("p-play","start","btn")}${button("p-reverse","rev")}
          <input id="p-rate" type="range" min="0" max="1000" aria-label="RPM">
          <input id="p-rpm" type="number" min=".1" max="3600" step="any" aria-label="RPM"><span>RPM</span>
        </div>
        <div class="p-readout">
          <output id="p-tone"></output><canvas width="400" height="72" id="p-wave"></canvas>
          <label>${label("volume")}<input type="range" id="p-volume" min="0" max="100" value="68"></label>
        </div>
        <div class="p-gesture p-row">
          <div class="p-tabs">${button("p-scratch","scratch")}${button("p-pick","pick")}</div>
          <p id="p-gesture-hint" class="p-note" data-press="scratchHint"></p>
        </div>
      </div>
      <div class="p-bottom">
        <div class="p-row">
          <b data-press="export"></b>
          <select id="p-dpi" aria-label="DPI"><option>150 DPI</option><option selected>300 DPI</option><option>600 DPI</option><option>1200 DPI</option></select>
          <output id="p-pixels"></output>
        </div>
        <div class="p-row">
          ${button("p-to-sheet","toSheet","btn btn-secondary disc-only")}
          <button class="btn" id="p-svg">↓ SVG</button><button class="btn btn-secondary" id="p-png">↓ PNG</button>
          ${button("p-print","print")}${button("p-tiles","tiles")}
        </div>
      </div>
      <p class="p-note" data-press="printHint"></p>
    </div>
    <aside class="p-options">
      <div class="sheet-only">
        <div class="p-head"><h2 data-press="sheet"></h2>${button("p-turn","switch")}</div>
        <div class="p-fields">
          <label class="p-select">${label("paper")}<select id="p-format"><option>A4</option><option>A3</option><option>A5</option><option>Letter</option><option>100 × 150</option>${options(["custom"])}</select></label>
          ${mm("p-pw","wide",10)}${mm("p-ph","high",10)}
        </div>
        ${section("insert",`
          <div class="p-fields">
            ${button("p-score","score")}${button("p-strip","voice")}
            ${button("p-platter","platter")}${button("p-add-bars","bars")}
          </div>
          <div class="p-row p-menu">
            <select id="p-pattern" aria-label="Pattern"><option data-i18n="ui.wave" value="wave"></option><option data-i18n="bar.vertical" value="vertical"></option><option data-i18n="ui.gliss" value="box"></option><option data-i18n="ui.fan" value="box-radial"></option>${voices}</select>
            ${button("p-add","add")}
          </div>`)}
        <div id="p-properties" hidden>
          <div class="p-section">
            <div class="p-row p-sub"><strong id="p-selected"></strong>${check("p-lock","lock")}</div>
            <div class="p-fields">${mm("p-x","X",-2400,2400)}${mm("p-y","Y",-2400,2400)}
              ${mm("p-w","wide",.1,2400)}${mm("p-h","high",.1,2400)}
              ${field("p-angle","rotate",-360,360,"°",1)}
              <button class="btn btn-secondary" id="p-90">↻ 90°</button>
            </div>
            <div id="p-bar-controls" class="p-fields">${field("p-bars","counts",1,2048,"",1)}${field("p-black","duty",1,99,"%",1)}</div>
            <div class="p-row p-menu">${button("p-center","center")}${button("p-native","native")}${button("p-copy","copy")}${button("p-del","del")}</div>
          </div>
        </div>
        <div class="p-section"><div class="p-row p-sub"><b data-press="layers"></b><div class="p-row">${button("p-up","raise")}${button("p-down","lower")}</div></div>
          <div id="p-layers"></div>
        </div>
      </div>
      <div class="disc-only">
        <div class="p-head"><h2 data-press="disc"></h2>
          <select id="p-diameter" aria-label="Diameter">
            <option value="120">CD · 120 mm</option><option value="80">Mini CD · 80 mm</option>
            <option value="175">7″ · 175 mm</option><option value="300">LP · 300 mm</option><option value="340">340 mm</option>${options(["custom"])}
          </select>
        </div>
        <div class="p-fields">
          ${mm("p-size","dia",40,420)}${mm("p-bore","bore",0,294)}
          ${field("p-count","rings",1,24,"",1)}
          <label class="p-select">${label("rpm")}<select id="p-speeds"><option value="33.3333333333">33⅓ RPM</option>${[45,78,90,300,600,1200,1500,1800,3000,3600].map(n=>'<option value="'+n+'">'+n+' RPM</option>').join("")}${options(["custom"])}</select></label>
        </div>
        <details class="advanced p-inertia"><summary data-press="inertia"></summary>
          <div class="p-fields">${slider("damping",100,"%")}${slider("brake")}${slider("return")}</div>
          <p class="p-note" data-press="inertiaHint"></p>
        </details>
        <details class="advanced"><summary data-press="set"></summary>
          <div class="p-fields">${mm("p-inner","inner",0,210)}${mm("p-margin","margin",.25,210)}</div>
          <div class="p-fields">${field("p-spot","spot",0,3,"mm",.01)}${check("p-guide","guide")}</div>
        </details>
        <div class="p-section">
          <div class="p-row p-sub"><b data-press="ring"></b><span class="p-note" data-press="lane"></span></div>
          <div id="p-lanes"></div>
          <p class="p-note p-keys" data-press="keys"></p>
          <div class="p-row p-menu">
            <select aria-label="Source" id="p-source">${options(["bars"])}${voices}<option value="current" data-press="voice"></option></select>
            <label class="file-label">${label("bind")}<input id="p-import" type="file" accept="audio/*,image/png,image/jpeg,image/webp"></label>
          </div>
          <p class="p-note" data-press="shared"></p>
          <div id="p-regular">
            <div class="p-fields">${field("p-num","counts",1,360,"",1)}${field("p-duty","duty",1,99,"%",1)}</div>
            <input id="p-num-slider" type="range" min="1" max="360" aria-label="Bars">
          </div>
          <div class="p-fields">
            <div id="p-arc-field">${mm("p-length","length",.001,1300)}</div>
            ${mm("p-width","width",.01,210)}
            ${field("p-phase","phase",-360,360,"°",1)}
            ${button("p-all","uniform")}
          </div>
          <div id="p-voice-meta"><div class="p-row p-sub"><strong id="p-clip"></strong>${button("p-original","normal")}</div>
            <output id="p-sampling"></output><p class="p-note" data-press="voiceHint"></p>
            <div class="p-row">${button("p-reduce","reduce")}${button("p-restore","restoreVoice")}</div>
            <p class="p-note" id="p-adapt" data-press="adaptInfo"></p>
          </div>
        </div>
      </div>
      <div class="p-message" id="p-message" role="status"></div>
    </aside>`;
  root.PressUI={t,html};
})(globalThis);
