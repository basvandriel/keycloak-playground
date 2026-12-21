from .auth import AccessTokenVerifier
from .resource_app import create_resource_app

SERVICE_NAME = "service-c"
REQUIRED_ROLE = "service-c-access"
RESOURCE = "invoices"

INVOICES: list[dict[str, object]] = [
    {
        "invoice_id": "INV-2026-001",
        "customer": "Acme GmbH",
        "total_eur": 1043.50,
        "status": "paid",
    },
    {
        "invoice_id": "INV-2026-002",
        "customer": "Globex AG",
        "total_eur": 129.00,
        "status": "open",
    },
    {
        "invoice_id": "INV-2026-003",
        "customer": "Initech Ltd",
        "total_eur": 349.50,
        "status": "overdue",
    },
]


def create_app(verifier: AccessTokenVerifier | None = None):
    return create_resource_app(
        service_name=SERVICE_NAME,
        title="Playground Service C - Invoices",
        required_role=REQUIRED_ROLE,
        resource=RESOURCE,
        items=INVOICES,
        verifier=verifier,
    )


app = create_app()
