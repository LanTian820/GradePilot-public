"""Offline PDF reader. Only page pixels go to the local Windows OCR process."""
import base64
import json
import os
from pathlib import Path
import re
import subprocess


def circles(pix, words):
    # Compare the inner digit with numeral samples on this page, never assume O = 0.
    try:
        import cv2
        import numpy as np
    except ImportError:
        return
    pixels = np.frombuffer(pix.samples, dtype=np.uint8).reshape(pix.height, pix.width)

    def components(word):
        x, y, w, h = (word[k] for k in 'xywh')
        crop = pixels[max(0,y-3):y+h+3, max(0,x-3):x+w+3]
        if not crop.size:
            return []
        _, labels, boxes, _ = cv2.connectedComponentsWithStats((crop < 180).astype('uint8'))
        return [(x,y,w,h,cv2.resize((labels[y:y+h,x:x+w] == i).astype('float32'),(16,28)))
                for i,(x,y,w,h,_) in enumerate(boxes) if i and h > 10 and w > 3]

    samples = []
    for word in words:
        if re.fullmatch('[1-9]', word['t']):
            parts = components(word)
            if len(parts) == 1:
                samples.append((word['t'], parts[0][-1]))
    for word in words:
        if not re.search('[O0]$', word['t']) or len(word['t']) > 6:
            continue
        parts = components(word)
        for x,y,w,h,_ in parts:
            if not .93 < w/h < 1.07:
                continue
            for a,b,c,d,glyph in parts:
                if x < a and y < b and a+c < x+w and b+d < y+h and .52 < d/h < .8:
                    scores = sorted((float(np.abs(img-glyph).mean()),n) for n,img in samples)
                    if scores and scores[0][0] < .25:
                        word['t'] = word['t'][:-1] + chr(0x245f + int(scores[0][1]))
                        break


def ocr(page, scale):
    import fitz
    pix = page.get_pixmap(matrix=fitz.Matrix(scale,scale),colorspace=fitz.csGRAY,alpha=False)
    exe = Path(os.environ['SystemRoot']) / 'System32/WindowsPowerShell/v1.0/powershell.exe'
    run = subprocess.run([str(exe), '-NoProfile','-NonInteractive','-File',str(Path(__file__).with_name('ocr.ps1'))],
                         input=base64.b64encode(pix.tobytes())+b'\n', capture_output=True, timeout=45,
                         creationflags=subprocess.CREATE_NO_WINDOW)
    if run.returncode:
        raise ValueError('无法运行 Windows 中文 OCR，请检查简体中文 OCR 组件与脚本执行权限。')
    words = json.loads(run.stdout)
    circles(pix, words)
    rows = []
    for word in sorted(words,key=lambda w:w['y']+w['h']/2):
        y = (word['y']+word['h']/2)/scale
        if not rows or y-rows[-1][0] > 8:
            rows.append((y,[]))
        rows[-1][1].append(word)
    return [(y,''.join(w['t'] for w in sorted(row,key=lambda w:w['x']))) for y,row in rows]


def scan(page):
    scale = min(4.5,3900/max(page.rect.width,page.rect.height))
    main, other = ocr(page,scale), ocr(page,scale*3.5/4.5)
    lines = []
    for y, line in main:
        alt = next((t for h,t in other if abs(h-y)<7), '')
        # Rescue dropped Latin labels only where both readings otherwise agree.
        if len(alt)>len(line) and re.sub('[A-Za-z]+','',alt)==re.sub('[A-Za-z]+','',line):
            line = alt
        missing = re.search(r'(.{3})的([A-Za-z]+)(.{1,3})',alt)
        if missing and missing[1]+'的'+missing[3] in line:
            line = line.replace(missing[1]+'的'+missing[3],missing[0],1)
        lines.append(line)
    return lines


def extract(data):
    try:
        import fitz
    except ImportError:
        return {'error':'请为本机 Python 安装 PyMuPDF 后重新打开细则库。'}
    try:
        raw = base64.b64decode(data['pdf'],validate=True)
        if not raw.startswith(b'%PDF-') or len(raw)>8*1024**2:
            raise ValueError('请选择不超过 8 MB 的 PDF。')
        with fitz.open(stream=raw,filetype='pdf') as doc:
            if doc.needs_pass or not 1<=len(doc)<=20:
                raise ValueError('仅支持未加密的 1～20 页 PDF。')
            pages = []
            for p in doc:
                text = p.get_text(sort=True).strip()
                scanned = len(re.findall('[一-鿿]',text)) < 12 or '�' in text
                if scanned:
                    text = '\n'.join(scan(p))
                pages.append(dict(text=text,scan=scanned))
            if sum(len(p['text']) for p in pages)>60000:
                raise ValueError('识别内容过长，请拆分 PDF 后导入。')
            return {'pages':pages}
    except ValueError as exc:
        return {'error':str(exc)[:160]}
    except Exception:
        return {'error':'PDF 无法解析或本机识别超时，请检查文件、中文 OCR 和 Python 依赖。'}
