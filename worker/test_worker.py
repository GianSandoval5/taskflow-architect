import unittest
from unittest.mock import Mock, patch
from uuid import uuid4

import psycopg
from pydantic import ValidationError

from consumer import handle
from projection import Event, to_csv


class ConsumerTests(unittest.TestCase):
    def setUp(self):
        self.payload = {
            "taskId": uuid4(),
            "ownerId": uuid4(),
            "version": 2,
            "action": "updated",
            "status": "DONE",
            "createdAt": "2026-01-01T00:00:00Z",
            "completedAt": "2026-01-01T00:01:30Z",
        }
        self.channel = Mock()
        self.method = Mock(delivery_tag=42)

    def send(self):
        handle(
            self.channel,
            self.method,
            Mock(message_id="demo"),
            Event(**self.payload).model_dump_json(),
        )

    def test_completion_duration(self):
        self.assertEqual(Event(**self.payload).duration(), 90)
        self.payload.update(status="IN_PROGRESS", completedAt=None)
        self.assertIsNone(Event(**self.payload).duration())

    def test_contract(self):
        self.payload.update(completedAt=None)
        with self.assertRaises(ValidationError):
            Event(**self.payload)

    def test_invalid_message_is_parked(self):
        handle(self.channel, self.method, Mock(message_id="demo"), b"{}")
        self.channel.basic_nack.assert_called_once_with(42, requeue=False)

    @patch("consumer.apply", side_effect=[psycopg.OperationalError(), True])
    def test_successful_retry(self, apply):
        self.send()
        self.assertEqual(apply.call_count, 2)
        self.channel.basic_ack.assert_called_once_with(42)

    @patch("consumer.apply", side_effect=psycopg.OperationalError())
    def test_failure_is_bounded(self, apply):
        self.send()
        self.assertEqual(apply.call_count, 3)
        self.channel.basic_nack.assert_called_once_with(42, requeue=False)
        self.channel.basic_ack.assert_not_called()

    def test_missing_average_is_blank(self):
        self.assertEqual(
            to_csv({"completed": 0, "averageSeconds": None}),
            "completed,averageSeconds\r\n0,\r\n",
        )
