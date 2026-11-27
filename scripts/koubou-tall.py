# Koubou (0.20.0) with taller text lines, for npm run store-headers. Koubou draws each line of text into a strip font_size x line_height
# tall, and its content format always passes 1.2, which cuts off the dots and tails below IBM Plex Sans Arabic's baseline (the hamza
# under إ, the dots under ب and ي, the tails of و and ر). The same Koubou, with that one default raised.
import sys

from koubou import config

config.TextOverlay.model_fields["line_height"].default = 1.6
config.TextOverlay.model_rebuild(force=True)

from koubou.cli import app  # noqa: E402  (after the change, so the CLI builds its models with it)

sys.exit(app())
