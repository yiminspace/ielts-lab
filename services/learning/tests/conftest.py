import pydantic_ai.models

# Learning tests must remain strictly offline using synthetic test doubles.
pydantic_ai.models.ALLOW_MODEL_REQUESTS = False
