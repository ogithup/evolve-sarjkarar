FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 SARJKARAR_ROOT=/app
WORKDIR /app/api
COPY api/pyproject.toml ./
RUN pip install --no-cache-dir "fastapi>=0.115" "uvicorn[standard]>=0.30" "pydantic>=2.7" "sqlalchemy>=2.0" \
      "geoalchemy2>=0.15" "alembic>=1.13" "psycopg[binary]>=3.2" "numpy>=1.26" "scipy>=1.13" "shapely>=2.0" \
      "pyproj>=3.6" "pyyaml>=6" "jinja2>=3.1" "pyjwt>=2.8" "SALib>=1.5" "python-multipart>=0.0.9" "requests>=2.32" \
      "pytest>=8" "pytest-cov>=5" "httpx>=0.27"
COPY api/ ./
COPY pipeline/ /app/pipeline/
COPY config/ /app/config/
RUN pip install --no-cache-dir --no-deps -e .
EXPOSE 8000
CMD ["uvicorn", "sarjkarar.main:app", "--host", "0.0.0.0", "--port", "8000"]
