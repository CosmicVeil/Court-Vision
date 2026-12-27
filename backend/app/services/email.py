"""Sending email through Resend's HTTPS API (https://resend.com/docs/api-reference/emails).

HTTPS rather than SMTP because Render's free web services block outbound SMTP ports.
"""
import os

import requests

from app.config import DEFAULT_EMAIL_FROM, is_production

RESEND_URL = 'https://api.resend.com/emails'
TIMEOUT_SECONDS = 10


def can_send_email() -> bool:
    """False only in production without a key: locally, send_email prints the message instead."""
    return bool(os.environ.get('RESEND_API_KEY')) or not is_production()


def send_email(to: str, subject: str, text: str, html: str) -> None:
    """Send one email. Raises when it can't be handed to Resend."""
    api_key = os.environ.get('RESEND_API_KEY')
    if not api_key:
        if is_production():
            raise RuntimeError('RESEND_API_KEY is not set')
        # Local development: the message holds a live reset link, so never do this in production logs.
        print(f"[email not sent: no RESEND_API_KEY]\nTo: {to}\nSubject: {subject}\n\n{text}", flush=True)
        return
    response = requests.post(
        RESEND_URL,
        headers={'Authorization': f'Bearer {api_key}'},
        json={
            'from': os.environ.get('EMAIL_FROM') or DEFAULT_EMAIL_FROM,
            'to': [to],
            'subject': subject,
            'text': text,
            'html': html,
        },
        timeout=TIMEOUT_SECONDS,
    )
    response.raise_for_status()
