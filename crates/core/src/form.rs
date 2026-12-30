//! Forms that visitors fill in.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::language::split_question;
use crate::syntax::{is_email, is_phone, js_trim};
use crate::{BlockDef, Issue, IssueCode, Rule};

pub(crate) const MAX_LABEL: usize = 120;
pub(crate) const MAX_OPTIONS: usize = 30;
pub(crate) const MAX_OPTION: usize = 100;

/// A question as stored in the section.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Question {
    /// The name the answer arrives under. It survives rewording or moving the question.
    pub id: String,
    pub kind: QuestionKind,
    pub label: String,
    pub required: bool,
    /// Only used with `choice`.
    pub options: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum QuestionKind {
    /// A person's name: the browser can fill it in.
    Name,
    /// One line.
    Text,
    /// Several lines.
    Message,
    Email,
    Phone,
    Choice,
}

/// An answer with its question, no longer tied to the form.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Answer {
    pub label: String,
    pub kind: AnswerKind,
    pub value: String,
}

/// How to present it: an email address can be written to.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AnswerKind {
    Text,
    Email,
    Phone,
}

/// The questions of a published section, if it is a form, in the main language: that is how
/// whoever reads the answers sees them.
pub fn questions(def: &BlockDef, props: &Map<String, Value>) -> Option<Vec<Question>> {
    let mut fields = def.fields.iter();
    let (name, _) = fields.find(|(_, field)| matches!(field.rule, Rule::Questions { .. }))?;
    let questions = props.get(name)?.as_array()?.iter();
    questions
        .map(|question| Question::deserialize(split_question(question)?.0).ok())
        .collect()
}

/// Checks what a visitor sent. Returns only what they answered, in form order, or
/// everything they have to fix.
pub fn answers(
    questions: &[Question],
    values: &BTreeMap<String, String>,
) -> Result<Vec<Answer>, Vec<Issue>> {
    let mut answers = Vec::new();
    let mut issues = Vec::new();
    let mut report = |field: &str, code| {
        issues.push(Issue {
            code,
            page_id: None,
            block_id: None,
            field: field.into(),
        });
    };
    for name in values.keys() {
        if !questions.iter().any(|question| question.id == *name) {
            report(name, IssueCode::UnknownField);
        }
    }
    for question in questions {
        let value = values.get(&question.id).map(String::as_str);
        // A form sent without JavaScript separates lines with CRLF.
        let value = js_trim(value.unwrap_or_default()).replace("\r\n", "\n");
        if value.is_empty() {
            if question.required {
                report(&question.id, IssueCode::Required);
            }
            continue;
        }
        // Counts Unicode characters, and each line break as one.
        let too_long = |max: usize| (value.chars().count() > max).then_some(IssueCode::TooLong);
        let (kind, problem) = match question.kind {
            QuestionKind::Name => (AnswerKind::Text, too_long(120)),
            QuestionKind::Text => (AnswerKind::Text, too_long(200)),
            QuestionKind::Message => (AnswerKind::Text, too_long(2000)),
            QuestionKind::Email => (
                AnswerKind::Email,
                (!is_email(&value)).then_some(IssueCode::InvalidEmail),
            ),
            QuestionKind::Phone => (
                AnswerKind::Phone,
                (!is_phone(&value)).then_some(IssueCode::InvalidPhone),
            ),
            QuestionKind::Choice => (
                AnswerKind::Text,
                (!question.options.contains(&value)).then_some(IssueCode::InvalidOption),
            ),
        };
        match problem {
            Some(code) => report(&question.id, code),
            None => answers.push(Answer {
                label: js_trim(&question.label).into(),
                kind,
                value,
            }),
        }
    }
    // Even if every question is optional, an empty message says nothing.
    if let ([first, ..], []) = (questions, answers.as_slice())
        && issues.is_empty()
    {
        issues.push(Issue {
            code: IssueCode::Required,
            page_id: None,
            block_id: None,
            field: first.id.clone(),
        });
    }
    if issues.is_empty() {
        Ok(answers)
    } else {
        Err(issues)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn form() -> Vec<Question> {
        let question = |id: &str, kind, label: &str, options: &[&str]| Question {
            id: id.into(),
            kind,
            label: label.into(),
            required: id == "q_name",
            options: options.iter().map(ToString::to_string).collect(),
        };
        vec![
            question("q_name", QuestionKind::Name, " Name ", &[]),
            question("q_email", QuestionKind::Email, "Email", &[]),
            question("q_phone", QuestionKind::Phone, "Phone", &[]),
            question("q_day", QuestionKind::Choice, "Day", &["Saturday"]),
        ]
    }

    fn check_with(
        form: &[Question],
        values: &[(&str, &str)],
    ) -> Result<Vec<Answer>, Vec<(String, IssueCode)>> {
        let values = values.iter().map(|(k, v)| (k.to_string(), v.to_string()));
        answers(form, &values.collect())
            .map_err(|issues| issues.into_iter().map(|i| (i.field, i.code)).collect())
    }

    #[test]
    fn keeps_what_was_answered_in_order() {
        let given = [
            ("q_phone", "+52 (961) 123-4567"),
            ("q_name", " Eva\r\nL "),
            ("q_day", ""),
        ];
        let answers = check_with(&form(), &given).unwrap();
        let shown: Vec<_> = answers.iter().map(|a| (&*a.label, &*a.value)).collect();
        assert_eq!(shown, [("Name", "Eva\nL"), ("Phone", "+52 (961) 123-4567")]);
    }

    #[test]
    fn reports_every_problem() {
        let long = "a".repeat(121);
        let given = [
            ("q_name", &*long),
            ("q_email", "eva@"),
            ("q_phone", "123"),
            ("q_day", "Monday"),
            ("other", "x"),
        ];
        let expected = [
            ("other", IssueCode::UnknownField),
            ("q_name", IssueCode::TooLong),
            ("q_email", IssueCode::InvalidEmail),
            ("q_phone", IssueCode::InvalidPhone),
            ("q_day", IssueCode::InvalidOption),
        ];
        assert_eq!(
            check_with(&form(), &given).unwrap_err(),
            expected.map(|(field, code)| (field.to_string(), code))
        );
        assert_eq!(
            check_with(&form(), &[("q_name", " \u{feff}\n")]).unwrap_err(),
            [("q_name".to_string(), IssueCode::Required)]
        );
    }

    #[test]
    fn an_empty_message_is_not_accepted() {
        let optional = &form()[1..];
        assert_eq!(
            check_with(optional, &[("q_email", ""), ("q_day", " ")]).unwrap_err(),
            [("q_email".to_string(), IssueCode::Required)]
        );
        assert!(check_with(optional, &[("q_day", "Saturday")]).is_ok());
    }
}
