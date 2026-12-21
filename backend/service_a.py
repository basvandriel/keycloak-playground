from .auth import AccessTokenVerifier
from .resource_app import create_resource_app

SERVICE_NAME = "service-a"
REQUIRED_ROLE = "service-a-access"
RESOURCE = "orders"

ORDERS: list[dict[str, object]] = [
    {"id": "ORD-1001", "description": "Mechanical keyboard", "amount_eur": 129.00},
    {"id": "ORD-1002", "description": "27-inch monitor", "amount_eur": 349.50},
    {"id": "ORD-1003", "description": "USB-C dock", "amount_eur": 89.99},
]


def create_app(verifier: AccessTokenVerifier | None = None):
    return create_resource_app(
        service_name=SERVICE_NAME,
        title="Playground Service A - Orders",
        required_role=REQUIRED_ROLE,
        resource=RESOURCE,
        items=ORDERS,
        verifier=verifier,
    )


app = create_app()
