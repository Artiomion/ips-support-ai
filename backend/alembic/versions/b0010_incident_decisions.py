"""Keep reviewed incident snapshots after the detection window ends."""

from alembic import op

revision = "b0010_incident_decisions"
down_revision = "b0009_customer_followups"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""
        CREATE TABLE incident_decisions (
            tenant_id uuid NOT NULL REFERENCES organizations(id),
            id uuid NOT NULL,
            category_id uuid NOT NULL,
            ticket_count bigint NOT NULL CHECK (ticket_count >= 3),
            state text NOT NULL CHECK (state IN ('confirmed', 'dismissed')),
            PRIMARY KEY (tenant_id, id),
            FOREIGN KEY (tenant_id, category_id) REFERENCES categories(tenant_id, id)
        )
    """)
    op.execute("""
        CREATE INDEX ix_tickets_incident_window ON tickets (tenant_id, created_at, category_id)
        WHERE category_id IS NOT NULL
    """)


def downgrade():
    op.execute("DROP INDEX ix_tickets_incident_window")
    op.execute("DROP TABLE incident_decisions")
