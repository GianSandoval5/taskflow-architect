locals {
  ports = { web = 8080, api = 3000, worker = 8000 }
  secrets = {
    web    = {}
    api    = { DATABASE_URL = var.secret_arns.api_db, AMQP_URL = var.secret_arns.api_mq, JWT_SECRET = var.secret_arns.jwt }
    worker = { DATABASE_URL = var.secret_arns.worker_db, AMQP_URL = var.secret_arns.worker_mq }
  }
  health = {
    web    = "wget -qO- http://127.0.0.1:8080/ >/dev/null"
    api    = "node -e \"fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(+!r.ok))\""
    worker = "python -c \"import urllib.request as u; u.urlopen('http://127.0.0.1:8000/health',timeout=2)\""
  }
}

resource "aws_ecs_cluster" "this" {
  name = "taskflow"
  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}

resource "aws_service_discovery_http_namespace" "this" {
  name = "taskflow"
}

resource "aws_cloudwatch_log_group" "app" {
  for_each          = local.ports
  name              = "/ecs/taskflow/${each.key}"
  retention_in_days = 30
}

resource "aws_iam_role" "execution" {
  for_each = local.ports
  name     = "taskflow-exec-${each.key}"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRole"
      Principal = { Service = "ecs-tasks.amazonaws.com" }
    }]
  })
}

resource "aws_iam_role_policy" "execution" {
  for_each = local.ports
  role     = aws_iam_role.execution[each.key].id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = concat([
      { Effect = "Allow", Action = ["ecr:GetAuthorizationToken"], Resource = "*" },
      { Effect = "Allow", Action = ["ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer", "ecr:BatchCheckLayerAvailability"], Resource = var.services[each.key].repository_arn },
      { Effect = "Allow", Action = ["logs:CreateLogStream", "logs:PutLogEvents"], Resource = "${aws_cloudwatch_log_group.app[each.key].arn}:*" }
      ], each.key == "web" ? [] : [
      { Effect = "Allow", Action = ["secretsmanager:GetSecretValue"], Resource = values(local.secrets[each.key]) }
    ])
  })
}

resource "aws_ecs_task_definition" "app" {
  for_each                 = local.ports
  family                   = "taskflow-${each.key}"
  network_mode             = "awsvpc"
  requires_compatibilities = ["FARGATE"]
  cpu                      = 512
  memory                   = 1024
  execution_role_arn       = aws_iam_role.execution[each.key].arn
  container_definitions = jsonencode([{
    name         = each.key
    image        = var.services[each.key].image
    essential    = true
    portMappings = [{ name = each.key, containerPort = each.value, protocol = "tcp" }]
    secrets      = [for name, arn in local.secrets[each.key] : { name = name, valueFrom = arn }]
    environment = each.key == "api" ? [
      { name = "WORKER_URL", value = "http://worker:8000" },
      { name = "COOKIE_SECURE", value = "true" },
      { name = "RUN_MIGRATIONS", value = "false" }
    ] : []
    healthCheck = {
      command     = ["CMD-SHELL", local.health[each.key]]
      interval    = 30
      timeout     = 5
      retries     = 3
      startPeriod = 60
    }
    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.app[each.key].name
        awslogs-region        = var.region
        awslogs-stream-prefix = "taskflow"
      }
    }
  }])
}

resource "aws_ecs_service" "app" {
  for_each                = local.ports
  name                    = each.key
  cluster                 = aws_ecs_cluster.this.id
  task_definition         = aws_ecs_task_definition.app[each.key].arn
  launch_type             = "FARGATE"
  desired_count           = 2
  enable_ecs_managed_tags = true
  depends_on              = [aws_iam_role_policy.execution]
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  network_configuration {
    subnets          = var.private_subnets
    security_groups  = [var.services[each.key].security_group_id]
    assign_public_ip = false
  }
  dynamic "load_balancer" {
    for_each = each.key == "web" ? [1] : []
    content {
      target_group_arn = var.web_target_group_arn
      container_name   = each.key
      container_port   = each.value
    }
  }
  service_connect_configuration {
    enabled   = true
    namespace = aws_service_discovery_http_namespace.this.arn
    dynamic "service" {
      for_each = each.key == "web" ? [] : [each.key]
      content {
        port_name = each.key
        client_alias {
          port     = each.value
          dns_name = each.key
        }
      }
    }
  }
}
