"""Shape-only reconstruction of one cut-out picture on the public Hunyuan3D-2.1 Space, without any account.

The picture is uploaded to Hugging Face. Anonymous use has about two minutes of GPU a day, enough for
two of these (about 30 s each); the textured endpoint asks for more than anonymous use allows.
No Hugging Face token of this machine is sent: the call below refuses to run if one would be.

  HF_HOME=<empty dir> HF_HUB_DISABLE_IMPLICIT_TOKEN=1 HF_HUB_DISABLE_TELEMETRY=1 \\
    uv run --no-project --python 3.12 --with gradio_client python tools/study_assets/hunyuan_shape.py cutout.png outdir
"""
import os
import sys

import huggingface_hub
from gradio_client import Client, handle_file


def main():
    picture, outdir = sys.argv[1], sys.argv[2]
    if os.environ.get('HF_HUB_DISABLE_IMPLICIT_TOKEN') != '1' or huggingface_hub.get_token():
        sys.exit('a Hugging Face token would be visible: set HF_HOME to an empty directory (see the top of this file)')
    os.makedirs(outdir, exist_ok=True)
    client = Client('tencent/Hunyuan3D-2.1', download_files=outdir, analytics_enabled=False, verbose=False)
    # the picture has its own transparency: the Space's background removal stays off (it kept a wooden
    # post behind one bird and the model grew it into a slab). Its multi-view slots are ignored by 2.1.
    result = client.predict(image=handle_file(picture), mv_image_front=None, mv_image_back=None,
                            mv_image_left=None, mv_image_right=None, steps=30, guidance_scale=5.0, seed=1234,
                            octree_resolution=384, check_box_rembg=False, num_chunks=8000, randomize_seed=False,
                            api_name='/shape_generation')
    mesh = result[0]['value'] if isinstance(result[0], dict) else result[0]
    print('mesh', mesh)
    print('stats', result[2])


if __name__ == '__main__':
    main()
