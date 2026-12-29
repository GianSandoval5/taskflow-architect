variable "region" {
  type    = string
  default = "us-east-1"
}

variable "private_subnets" {
  type = list(string)
  validation {
    condition     = length(distinct(var.private_subnets)) >= 2
    error_message = "Provide private subnets in at least two availability zones."
  }
}

variable "web_target_group_arn" {
  description = "Existing ALB target group (ip, HTTP 8080, health path /)."
  type        = string
}

variable "services" {
  description = "ECR images pinned by digest and one existing security group per service."
  type = map(object({
    image             = string
    repository_arn    = string
    security_group_id = string
  }))
  validation {
    condition = toset(keys(var.services)) == toset(["web", "api", "worker"]) && alltrue([
      for s in values(var.services) : can(regex("@sha256:[a-f0-9]{64}$", s.image))
    ])
    error_message = "Provide web, api and worker images by SHA-256 digest."
  }
}

variable "secret_arns" {
  description = "Secrets Manager ARNs only. Use separate TLS connection strings for each role."
  type = object({
    api_db    = string
    worker_db = string
    api_mq    = string
    worker_mq = string
    jwt       = string
  })
}
