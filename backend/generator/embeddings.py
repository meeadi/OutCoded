"""Turn questions into fingerprints (embeddings), on your own machine, for free.

Uses a small open model (BAAI/bge-small-en-v1.5, 384 numbers per text) through
fastembed. The first run downloads it once (~130 MB) and caches it.
"""

MODEL = "BAAI/bge-small-en-v1.5"


class Embedder:
    def __init__(self) -> None:
        from fastembed import TextEmbedding  # only the generator needs this library

        self.model = TextEmbedding(MODEL)

    def embed(self, texts: list[str]) -> list[list[float]]:
        return [[float(x) for x in vector] for vector in self.model.embed(texts)]