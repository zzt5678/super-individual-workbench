import io
from http.server import BaseHTTPRequestHandler, HTTPServer

import torch
from diffusers import DiffusionPipeline

if not torch.cuda.is_available():
    raise SystemExit("CUDA is required")

pipe = DiffusionPipeline.from_pretrained("/models/posterforge-xl", torch_dtype=torch.float16).to("cuda")


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        words = self.rfile.read(int(self.headers["Content-Length"])).decode("utf-8")
        image = pipe(words, height=1536, width=1024, num_inference_steps=30).images[0]
        out = io.BytesIO()
        image.save(out, "PNG")
        self.send_response(200)
        self.send_header("Content-Type", "image/png")
        self.end_headers()
        self.wfile.write(out.getvalue())


HTTPServer(("0.0.0.0", 7860), Handler).serve_forever()
