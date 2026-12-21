from .auth import AccessTokenVerifier
from .resource_app import create_resource_app

SERVICE_NAME = "service-b"
REQUIRED_ROLE = "service-b-access"
RESOURCE = "inventory"

INVENTORY: list[dict[str, object]] = [
    {"sku": "KB-001", "product": "Mechanical keyboard", "in_stock": 42},
    {"sku": "MON-027", "product": "27-inch monitor", "in_stock": 7},
    {"sku": "DOCK-USB-C", "product": "USB-C dock", "in_stock": 0},
]


def create_app(verifier: AccessTokenVerifier | None = None):
    return create_resource_app(
        service_name=SERVICE_NAME,
        title="Playground Service B - Inventory",
        required_role=REQUIRED_ROLE,
        resource=RESOURCE,
        items=INVENTORY,
        verifier=verifier,
    )


app = create_app()
