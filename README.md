# 안내문 달력

안내문 사진을 올리면 AI가 글자를 읽고 날짜, 장소, 준비물을 찾아 달력에 넣어 주는 웹앱입니다.

사진은 서버로 보내지 않고 브라우저 안에서만 읽습니다. 서버가 필요 없어서 이 폴더를 그대로 올리면 실행됩니다.

- `index.html`, `style.css`, `app.js`: 화면
- `ocr-worker.js`: 사진에서 글자 읽기
- `extract.js`: 읽은 글에서 날짜와 내용 나누기, 달력 파일 만들기
- `samples/`: 직접 만든 예시 안내문(학교, 아파트, 도서관은 모두 가상)
- `ai/`: 공개 AI 모델과 실행 라이브러리

컴퓨터에서 열 때는 이 폴더에서 `python -m http.server 8000`을 실행하고 `http://localhost:8000`으로 들어갑니다.

## 사용한 것

- 글자 찾기 모델 PP-OCRv4 det (PaddleOCR, Apache 2.0, https://huggingface.co/SWHL/RapidOCR)
- 글자 읽기 모델 korean PP-OCRv5 mobile rec (PaddleOCR, Apache 2.0, https://huggingface.co/PaddlePaddle/korean_PP-OCRv5_mobile_rec_onnx)
- ONNX Runtime Web 1.31.1 (MIT)
- 글꼴 Pretendard (SIL OFL)
- 개발에 생성형 AI Claude를 사용했습니다.
