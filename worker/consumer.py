"""Manual acknowledgement after commit. Invalid messages go straight to the DLQ."""

import os
from threading import Event as Flag

import pika
import psycopg
from pydantic import ValidationError

from projection import Event, apply, log

QUEUE = "taskflow.events.v1"
ready = Flag()


def handle(channel, method, properties, body):
    try:
        event = Event.model_validate_json(body)
    except ValidationError:
        log("invalid_event", messageId=properties.message_id)
        channel.basic_nack(method.delivery_tag, requeue=False)
        return

    for attempt in range(3):
        try:
            changed = apply(event)
            break
        except psycopg.Error:
            if attempt == 2:
                log("projection_failed", messageId=properties.message_id)
                channel.basic_nack(method.delivery_tag, requeue=False)
                return
            channel.connection.sleep(2**attempt)
    channel.basic_ack(method.delivery_tag)
    log(
        "projected" if changed else "duplicate_or_stale",
        messageId=properties.message_id,
    )


def consume(stop: Flag):
    while not stop.is_set():
        connection = None
        try:
            params = pika.URLParameters(os.environ["AMQP_URL"])
            params.socket_timeout = 4
            params.blocked_connection_timeout = 8
            connection = pika.BlockingConnection(params)
            channel = connection.channel()
            channel.queue_declare(queue=QUEUE + ".dead", durable=True)
            channel.queue_declare(
                queue=QUEUE,
                durable=True,
                arguments={
                    "x-dead-letter-exchange": "",
                    "x-dead-letter-routing-key": QUEUE + ".dead",
                },
            )
            channel.basic_qos(prefetch_count=8)
            channel.basic_consume(
                queue=QUEUE, on_message_callback=handle, auto_ack=False
            )
            ready.set()
            log("consumer_ready")
            while not stop.is_set():
                connection.process_data_events(time_limit=1)
        except (pika.exceptions.AMQPError, OSError) as exc:
            log("consumer_interrupted", error=type(exc).__name__)
        finally:
            ready.clear()
            if connection and connection.is_open:
                try:
                    connection.close()
                except pika.exceptions.AMQPError:
                    pass
        stop.wait(3)
