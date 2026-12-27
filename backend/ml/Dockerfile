# The model service. Build it from the folder backend: docker compose build model
FROM python:3.12-slim
RUN pip install --no-cache-dir onnxruntime==1.32.0 tokenizers==0.23.3 numpy==2.5.5 && useradd --system loansniff && mkdir /app /model
# The files come out of the training zip readable for their owner only, so set the rights here.
COPY --chmod=755 ml/serve.py ml/clean.py /app/
COPY --chmod=755 model/model.onnx model/tokenizer.json model/info.json tests/model-samples.json /model/
USER loansniff
ENV MODEL_DIR=/model HOST=0.0.0.0 PORT=8000 PYTHONDONTWRITEBYTECODE=1
HEALTHCHECK --interval=15s --timeout=5s --start-period=90s CMD ["python", "-c", "import urllib.request as u; u.urlopen('http://127.0.0.1:8000/health', timeout=4)"]
CMD ["python", "/app/serve.py"]
