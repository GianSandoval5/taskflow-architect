mock_provider "aws" {}

variables {
  private_subnets      = ["subnet-0123456789abcdef0", "subnet-0123456789abcdef1"]
  web_target_group_arn = "arn:aws:elasticloadbalancing:us-east-1:123456789012:targetgroup/taskflow/0123456789abcdef"
  services = {
    for name in ["api", "worker", "web"] : name => {
      image             = "123456789012.dkr.ecr.us-east-1.amazonaws.com/${name}@sha256:${sha256(name)}"
      repository_arn    = "arn:aws:ecr:us-east-1:123456789012:repository/${name}"
      security_group_id = "sg-${substr(sha256(name), 0, 17)}"
    }
  }
  secret_arns = {
    for key in ["api_db", "worker_db", "api_mq", "worker_mq", "jwt"] :
    key => "arn:aws:secretsmanager:us-east-1:123456789012:secret:${key}-ABCDEF"
  }
}

run "private_services" {
  command = plan
  assert {
    condition     = length(aws_ecs_service.app) == 3 && alltrue([for service in aws_ecs_service.app : !service.network_configuration[0].assign_public_ip])
    error_message = "The three services must stay private."
  }
  assert {
    condition     = length(aws_ecs_service.app["web"].load_balancer) == 1 && length(aws_ecs_service.app["api"].load_balancer) == 0 && length(aws_ecs_service.app["worker"].load_balancer) == 0
    error_message = "Only Nginx should receive load balancer traffic."
  }
  assert {
    condition     = length(local.secrets.web) == 0 && !contains(values(local.secrets.worker), var.secret_arns.jwt)
    error_message = "Only the API should receive the signing secret."
  }
}
