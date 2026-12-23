# The stand-in ticket system and pager, next to n8n so calls between them never cross the Docker-to-host link.
FROM python:3.12-slim
RUN pip install --no-cache-dir fastapi==0.168.4 uvicorn==0.58.0 "psycopg[binary]==3.3.10" psycopg-pool==3.3.4
ENV PYTHONPATH=/app/src PYTHONUNBUFFERED=1
WORKDIR /app
USER nobody
CMD ["uvicorn", "noheat.services:app", "--host", "0.0.0.0", "--port", "8091", "--log-level", "warning"]
